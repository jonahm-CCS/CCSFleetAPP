import test from 'node:test';
import assert from 'node:assert/strict';
import {applySupplyOperation,SupplyError} from '../supabase/functions/company-supplies/model.mjs';
import {supplyAccess,supplySummary,supplyDeliveryCsv} from '../company-supplies.js';
const create=()=>({regions:[{id:'region-one',name:'Test region'}],warehouses:[{id:'warehouse-one',regionId:'region-one',name:'Test warehouse',kind:'Warehouse',address:'',phones:'',access:''},{id:'office-one',regionId:'region-one',name:'Test office',kind:'Office'}],items:[{id:'can',warehouseId:'warehouse-one',name:'Trash can',variant:'',quantity:10,unitCostCents:2500,lowStock:2,verified:false},{id:'vest',warehouseId:'warehouse-one',name:'Vest',variant:'Large',quantity:3,unitCostCents:600,lowStock:2,verified:true}],movements:[],operations:[]});
const when='2026-12-28T15:00:00.000Z';
const common={warehouseId:'warehouse-one',actor:'Test person',date:'2026-12-28',note:''};
const receive={...common,action:'receive',requestId:'receipt-one',itemId:'can',quantity:5};
const delivery={...common,action:'deliver',requestId:'delivery-one',property:'Test property',address:'123 Test Way',lines:[{itemId:'can',quantity:3},{itemId:'vest',quantity:2}]};
test('receipt increments stock and records immutable receipt; no double addition on retry',()=>{
 const initial=create(),next=applySupplyOperation(initial,receive,when);
 assert.equal(initial.items[0].quantity,10);assert.equal(next.items[0].quantity,15);
 assert.equal(next.movements[0].kind,'Receipt');assert.equal(next.movements[0].lines[0].quantity,5);
 assert.equal(applySupplyOperation(next,receive,when),next);
});
test('multi-item delivery deducts all quantities and records full destination with pricing snapshot',()=>{
 const initial=create(),next=applySupplyOperation(initial,delivery,when);
 assert.deepEqual(next.items.map(i=>i.quantity),[7,1]);assert.deepEqual(initial.items.map(i=>i.quantity),[10,3]);
 const m=next.movements[0];assert.equal(m.kind,'Delivery');assert.equal(m.property,'Test property');assert.equal(m.address,'123 Test Way');
 assert.equal(m.lines[0].unitCostCents,2500);assert.equal(m.lines.length,2);
 assert.equal(applySupplyOperation(next,delivery,when),next);
});
test('invalid delivery is fully rejected and preserves all stock and history',()=>{
 const initial=create();
 for(const lines of [[{itemId:'can',quantity:2},{itemId:'vest',quantity:4}],[{itemId:'can',quantity:1},{itemId:'can',quantity:1}],[{itemId:'can',quantity:-1}],[],[{itemId:'can',quantity:1.5}]]){
  assert.throws(()=>applySupplyOperation(initial,{...delivery,lines},when),SupplyError);
 }
 assert.throws(()=>applySupplyOperation(initial,{...delivery,property:''},when),SupplyError);
 assert.throws(()=>applySupplyOperation(initial,{...delivery,date:'2026-02-30'},when),SupplyError);
 assert.deepEqual(initial.items.map(i=>i.quantity),[10,3]);assert.equal(initial.movements.length,0);
});
test('new items, location restrictions, physical count and duplicate checking',()=>{
 let s=create();
 const add={...common,action:'receive',requestId:'new-bags',itemId:'',name:'Bags',variant:'XL',quantity:4,unitCostCents:1500,lowStock:1};
 s=applySupplyOperation(s,add,when);assert.equal(s.items[2].quantity,4);
 assert.throws(()=>applySupplyOperation(s,{...add,requestId:'duplicate'},when),SupplyError);
 const office=applySupplyOperation(s,{...add,requestId:'in-office',warehouseId:'office-one'},when);assert.equal(office.items.at(-1).warehouseId,'office-one');assert.equal(office.items.at(-1).quantity,4);
 s=applySupplyOperation(s,{...common,action:'count',requestId:'physical-count',itemId:'can',quantity:8,unitCostCents:2600,lowStock:3,note:'Physical verification'},when);
 assert.equal(s.items[0].quantity,8);assert.equal(s.items[0].verified,true);assert.equal(s.movements[0].lines[0].quantity,-2);
 assert.equal(s.movements[0].lines[0].previousQuantity,10);
});
test('region and warehouse editing enforce unique names and encrypted access notes',()=>{
 let s=create();
 s=applySupplyOperation(s,{action:'region',requestId:'region-two',name:'Test second region'},when);
 const warehouse={action:'warehouse',requestId:'new-warehouse',regionId:'region-two',name:'Test second warehouse',kind:'Warehouse',address:'Some address',phones:'555-0100',access:'v1.YWJj'};
 s=applySupplyOperation(s,warehouse,when);
 assert.equal(s.warehouses.at(-1).id,'new-warehouse');assert.equal(s.warehouses.at(-1).access,'v1.YWJj');
 assert.throws(()=>applySupplyOperation(s,{...warehouse,requestId:'another',access:'plaintext code'},when),SupplyError);
 assert.throws(()=>applySupplyOperation(s,{...warehouse,requestId:'duplicate'},when),SupplyError);
});
test('metrics and delivery CSV use recorded balances and safe escaping',()=>{
 const s=applySupplyOperation(create(),{...delivery,property:'=literal item',address:'Test, address'},when);
 const summary=supplySummary(s);
 assert.equal(summary.units,8);assert.equal(summary.value,18100);assert.equal(summary.warehouses,1);assert.equal(summary.low,1);
 const csv=supplyDeliveryCsv(s.movements,s.regions);
 assert.ok(csv.includes('"\'=literal item"'));assert.ok(csv.includes('"Test, address"'));assert.ok(csv.includes('"75.00"'));
 assert.ok(!csv.includes('access'));
});
test('warehouse access encryption is domain and warehouse bound',async()=>{
 const auth=await supplyAccess('test-only-password');
 assert.match(auth.proof,/^[a-f0-9]{64}$/);
 const cipher=await auth.encrypt('test access note','warehouse-one');
 assert.notEqual(cipher,'test access note');assert.equal(await auth.decrypt(cipher,'warehouse-one'),'test access note');
 await assert.rejects(auth.decrypt(cipher,'another-warehouse'));
 assert.equal(await auth.encrypt('','warehouse-one'),'');
});
test('Company Supplies is wired into Asset navigation and keeps the shared session across tabs',async()=>{
 const fs=await import('node:fs/promises');
 const app=await fs.readFile(new URL('../app.js',import.meta.url),'utf8');
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(app,/\['supplies','▦','Company Supplies'\]/);
 assert.match(app,/supplies:supplies\.page/);
 assert.match(app,/if\(page!=='supplies'\)supplies\.closeDetails\(\)/);
 assert.doesNotMatch(app,/if\(page!=='supplies'\)supplies\.lock\(\)/);
 assert.match(app,/API_BASE\.replace\('fleet-api','company-supplies'\)/);
 assert.match(html,/company-supplies\.css/);
});
const newCategory={action:'category',requestId:'shared-gloves',warehouseId:'warehouse-one',name:'Gloves',variant:'Large',unitCostCents:1000,lowStock:4,scope:'all'};
test('standard categories create zero-unit placeholders for every warehouse and office, including future locations',()=>{
 let s=applySupplyOperation(create(),newCategory,when);
 assert.equal(s.catalog.length,1);
 assert.equal(s.items.filter(i=>i.categoryId==='shared-gloves').length,2);
 assert.ok(s.items.filter(i=>i.categoryId==='shared-gloves').every(i=>i.quantity===0&&i.placeholder&&!i.verified));
 assert.equal(supplySummary(s).expected,2);
 assert.equal(supplySummary(s).low,0);
 s=applySupplyOperation(s,{action:'warehouse',requestId:'new-location',regionId:'region-one',kind:'Warehouse',name:'Future warehouse',address:'',phones:'',access:''},when);
 assert.equal(s.items.filter(i=>i.categoryId==='shared-gloves').length,3);
 assert.equal(s.items.find(i=>i.warehouseId==='new-location').quantity,0);
});
test('a location-only category stays local and cannot duplicate an existing item',()=>{
 const s=applySupplyOperation(create(),{...newCategory,scope:'location'},when);
 assert.equal(s.catalog.length,0);
 assert.equal(s.items.filter(i=>i.name==='Gloves').length,1);
 assert.equal(s.items.at(-1).warehouseId,'warehouse-one');
 assert.throws(()=>applySupplyOperation(s,{...newCategory,scope:'location',requestId:'dup-gloves'},when),SupplyError);
});
test('global category promotion preserves existing quantities, costs, IDs and movement history',()=>{
 const initial=create();
 const s=applySupplyOperation(initial,{...newCategory,name:'trash CAN',variant:'',unitCostCents:9999,requestId:'standard-can'},when);
 const old=s.items.find(i=>i.id==='can');
 assert.equal(old.quantity,10);assert.equal(old.unitCostCents,2500);assert.equal(old.categoryId,'standard-can');
 assert.equal(s.items.filter(i=>i.categoryId==='standard-can').length,2);
 assert.equal(s.items.find(i=>i.warehouseId==='office-one').quantity,0);
 assert.deepEqual(s.movements,initial.movements);
 assert.equal(applySupplyOperation(s,{...newCategory,name:'trash CAN',variant:'',unitCostCents:9999,requestId:'standard-can'},when),s);
});
test('receiving and delivering supplies works from office locations and expected placeholders become counted stock',()=>{
 let s=applySupplyOperation(create(),newCategory,when);
 const item=s.items.find(i=>i.warehouseId==='office-one');
 s=applySupplyOperation(s,{...common,action:'receive',requestId:'office-receipt',warehouseId:'office-one',itemId:item.id,quantity:5},when);
 const received=s.items.find(i=>i.id===item.id);assert.equal(received.placeholder,false);assert.equal(received.quantity,5);
 s=applySupplyOperation(s,{...delivery,requestId:'office-delivery',warehouseId:'office-one',lines:[{itemId:item.id,quantity:2}]},when);
 assert.equal(s.items.find(i=>i.id===item.id).quantity,3);assert.equal(s.movements[0].warehouseName,'Test office');
});
test('supply-category UI exposes explicit local and global scope and allows office inventory',async()=>{
 const fs=await import('node:fs/promises');
 const ui=await fs.readFile(new URL('../company-supplies.js',import.meta.url),'utf8');
 assert.match(ui,/Create a new supply category/);
 assert.match(ui,/name="scope"/);
 assert.match(ui,/All warehouses and offices \(including future locations\)/);
 assert.match(ui,/Office supplies/);
 assert.doesNotMatch(ui,/if\(w\.kind!=='Warehouse'\)return details/);
});
test('property delivery records a destination and receiving contact',()=>{
 const s=applySupplyOperation(create(),{...delivery,destinationType:'Property',destinationName:'Example Apartments',property:undefined,recipient:'Property manager',contactPhone:'555-0100'},when);
 const m=s.movements[0];assert.equal(m.destinationType,'Property');assert.equal(m.destinationName,'Example Apartments');assert.equal(m.property,'Example Apartments');assert.equal(m.recipient,'Property manager');assert.equal(m.contactPhone,'555-0100');assert.equal(m.address,delivery.address);
 const csv=supplyDeliveryCsv([m],s.regions);
 assert.ok(csv.includes('"Destination type"'));assert.ok(csv.includes('"Receiving contact"'));assert.ok(csv.includes('"Property manager"'));assert.ok(csv.includes('"555-0100"'));
});
test('person handoff can identify a recipient and records a handoff location',()=>{
 const s=applySupplyOperation(create(),{...delivery,requestId:'person-handoff',destinationType:'Person / other',destinationName:'Team member',address:'Meet at local office'},when);
 const m=s.movements[0];assert.equal(m.destinationName,'Team member');assert.equal(m.recipient,'Team member');assert.equal(m.address,'Meet at local office');assert.equal(m.destinationWarehouseId,null);
});
test('CCS transfer atomically deducts and receives stock, preserving company-wide quantity',()=>{
 let before=create();
 before.warehouses.find(w=>w.id==='office-one').address='100 Office Way';
 before=applySupplyOperation(before,{...newCategory,name:'Trash can',variant:'',requestId:'standard-can'},when);
 const beforeUnits=supplySummary(before).units;
 const transfer={...delivery,requestId:'internal-transfer',destinationType:'CCS location',destinationWarehouseId:'office-one',address:'',recipient:'Receiving manager',lines:[{itemId:'can',quantity:3},{itemId:'vest',quantity:2}]};
 const s=applySupplyOperation(before,transfer,when);
 const m=s.movements[0];assert.equal(m.destinationType,'CCS location');assert.equal(m.destinationName,'Test office');assert.equal(m.destinationWarehouseId,'office-one');assert.equal(m.address,'100 Office Way');assert.equal(m.recipient,'Receiving manager');
 assert.equal(s.items.find(i=>i.id==='can').quantity,7);
 assert.equal(s.items.find(i=>i.id===m.lines[0].destinationItemId).quantity,3);
 assert.equal(s.items.find(i=>i.id===m.lines[1].destinationItemId).quantity,2);
 assert.equal(s.items.find(i=>i.id===m.lines[0].destinationItemId).placeholder,false);
 assert.equal(supplySummary(s).units,beforeUnits);
 assert.equal(applySupplyOperation(s,transfer,when),s);
});
test('invalid transfers and empty-stock deliveries cannot change balances',()=>{
 const before=create();
 for(const extra of [{destinationWarehouseId:'warehouse-one'},{destinationWarehouseId:'nonexistent'},{destinationWarehouseId:'office-one',address:''},{destinationWarehouseId:'office-one',lines:[{itemId:'vest',quantity:4}]}]){
  assert.throws(()=>applySupplyOperation(before,{...delivery,destinationType:'CCS location',destinationWarehouseId:'office-one',...extra},when),SupplyError);
 }
 const empty=create();empty.items.forEach(i=>{i.quantity=0;i.placeholder=true});
 assert.throws(()=>applySupplyOperation(empty,delivery,when),SupplyError);
 assert.equal(before.movements.length,0);assert.deepEqual(before.items.map(i=>i.quantity),[10,3]);
});
test('Record Delivery opens with zero inventory and exposes destination and recipient controls',async()=>{
 const fs=await import('node:fs/promises');
 const ui=await fs.readFile(new URL('../company-supplies.js',import.meta.url),'utf8');
 assert.match(ui,/button\('Record delivery','deliver',w\.id,true\)/);
 assert.match(ui,/name="destinationType"/);assert.match(ui,/name="destinationWarehouseId"/);
 assert.match(ui,/name="destinationName"/);assert.match(ui,/Receiving person \/ contact/);
 assert.match(ui,/No available inventory at this location/);
 assert.match(ui,/if\(!available\)small\.querySelector\('#supply-form button\[type=submit\]'\)\.disabled=true/);
});
test('receipt prices are editable, preserved in history, and become the next expected price',()=>{
 const initial=create(),first=applySupplyOperation(initial,{...receive,receiptUnitCostCents:3000,quantity:2},when);
 let item=first.items.find(i=>i.id==='can');
 assert.equal(item.quantity,12);assert.equal(item.unitCostCents,3000);assert.equal(item.lastReceiptCostCents,3000);
 assert.equal(item.inventoryValueCents,31000);assert.equal(first.movements[0].lines[0].expectedUnitCostCents,2500);
 assert.equal(first.movements[0].lines[0].unitCostCents,3000);assert.equal(first.movements[0].lines[0].lineValueCents,6000);
 const second=applySupplyOperation(first,{...receive,requestId:'receipt-second',quantity:3,receiptUnitCostCents:3500},when);
 item=second.items.find(i=>i.id==='can');
 assert.equal(item.inventoryValueCents,41500);assert.equal(item.unitCostCents,3500);assert.equal(item.lastReceiptCostCents,3500);
 assert.equal(second.movements[1].lines[0].unitCostCents,3000);
 assert.equal(second.movements[0].lines[0].expectedUnitCostCents,3000);
 assert.equal(second.movements[0].lines[0].lineValueCents,10500);
 assert.equal(supplySummary(second).value,43300);
 assert.equal(applySupplyOperation(second,{...receive,requestId:'receipt-second',quantity:3,receiptUnitCostCents:3500},when),second);
});
test('legacy receipts retain current expected price and explicit zero-price receipts are valid',()=>{
 const first=applySupplyOperation(create(),{...receive,quantity:2,unitCostCents:0},when);
 assert.equal(first.items[0].unitCostCents,2500);assert.equal(first.items[0].inventoryValueCents,30000);
 const second=applySupplyOperation(first,{...receive,quantity:1,requestId:'zero-price',receiptUnitCostCents:0},when);
 assert.equal(second.items[0].unitCostCents,0);assert.equal(second.items[0].inventoryValueCents,30000);
 for(const price of [-1,1.5,null,100000001]){
  assert.throws(()=>applySupplyOperation(first,{...receive,requestId:'invalid-price',receiptUnitCostCents:price},when),SupplyError);
 }
});
test('price changes do not reprice prior stock, deliveries or CCS transfers preserve exact allocated value',()=>{
 let s=applySupplyOperation(create(),{...receive,quantity:2,receiptUnitCostCents:3000},when);
 const before=supplySummary(s).value;
 s.warehouses.find(w=>w.id==='office-one').address='100 Office Way';
 const first=s;
 s=applySupplyOperation(s,{...delivery,requestId:'priced-transfer',destinationType:'CCS location',destinationWarehouseId:'office-one',lines:[{itemId:'can',quantity:3}]},when);
 const line=s.movements[0].lines[0],amount=Math.round(31000/12*3);
 assert.equal(line.lineValueCents,amount);
 assert.equal(supplySummary(s).value,before);
 assert.equal(s.items.find(i=>i.id==='can').inventoryValueCents,31000-amount);
 assert.equal(s.items.find(i=>i.id===line.destinationItemId).inventoryValueCents,amount);
 assert.equal(s.items.find(i=>i.id==='can').unitCostCents,3000);
 assert.equal(first.items.find(i=>i.id==='can').inventoryValueCents,31000);
 const external=applySupplyOperation(s,{...delivery,requestId:'priced-external',lines:[{itemId:'can',quantity:1}]},when);
 assert.equal(supplySummary(external).value,before-external.movements[0].lines[0].lineValueCents);
 const csv=supplyDeliveryCsv([external.movements[0]],external.regions);
 assert.ok(csv.includes((external.movements[0].lines[0].lineValueCents/100).toFixed(2)));
});
test('physical count correction preserves existing value and changes only the corrected quantity',()=>{
 const initial=applySupplyOperation(create(),{...receive,quantity:2,receiptUnitCostCents:3000},when);
 const same=applySupplyOperation(initial,{...common,action:'count',requestId:'reprice-estimate',itemId:'can',quantity:12,unitCostCents:4000,lowStock:2,note:'Update estimate'},when);
 assert.equal(same.items[0].inventoryValueCents,31000);assert.equal(same.items[0].unitCostCents,4000);
 const add=applySupplyOperation(same,{...common,action:'count',requestId:'count-add',itemId:'can',quantity:13,unitCostCents:4000,lowStock:2,note:'New count'},when);
 assert.equal(add.items[0].inventoryValueCents,35000);
});
test('row Add stock is locked to one item and has an editable receipt price and live total',async()=>{
 const fs=await import('node:fs/promises');
 const ui=await fs.readFile(new URL('../company-supplies.js',import.meta.url),'utf8');
 assert.match(ui,/const locked=item\?/);assert.match(ui,/type="hidden" name="itemId"/);
 assert.match(ui,/dataset\.lockedItem=item\.id/);assert.match(ui,/op\.itemId=f\.dataset\.lockedItem\|\|v\.itemId/);
 assert.match(ui,/Expected unit cost \(\$\) — editable/);assert.match(ui,/name=receiptCost/);
 assert.match(ui,/Receipt total/);assert.match(ui,/updateReceiptTotal/);
});
test('one operation creates a global category and records starting stock only at the selected location',()=>{
 const initial=create();
 const op={...newCategory,initialQuantity:7,receiptUnitCostCents:1100,actor:'Test receiver',date:'2026-12-28',note:'First purchase'};
 const s=applySupplyOperation(initial,op,when);
 const records=s.items.filter(i=>i.categoryId===newCategory.requestId);
 assert.equal(records.length,2);
 const local=records.find(i=>i.warehouseId==='warehouse-one'),office=records.find(i=>i.warehouseId==='office-one');
 assert.equal(local.quantity,7);assert.equal(local.inventoryValueCents,7700);assert.equal(local.unitCostCents,1100);
 assert.equal(office.quantity,0);assert.equal(office.placeholder,true);assert.equal(office.unitCostCents,newCategory.unitCostCents);
 assert.equal(s.movements.length,1);assert.equal(s.movements[0].kind,'Receipt');assert.equal(s.movements[0].lines[0].itemId,local.id);assert.equal(s.movements[0].lines[0].lineValueCents,7700);
 assert.equal(initial.items.length,2);assert.equal(initial.movements.length,0);
 assert.equal(applySupplyOperation(s,op,when),s);
});
test('new local category can be created with zero starting stock and without receipt details',()=>{
 const initial=create();
 const s=applySupplyOperation(initial,{...newCategory,scope:'location',initialQuantity:0},when);
 assert.equal(s.items.at(-1).quantity,0);assert.equal(s.items.at(-1).placeholder,true);assert.equal(s.catalog.length,0);assert.equal(s.movements.length,0);
});
test('invalid initial receipt rejects the whole category and leaves existing inventory intact',()=>{
 const initial=create();
 assert.throws(()=>applySupplyOperation(initial,{...newCategory,initialQuantity:5,receiptUnitCostCents:1100,date:'2026-12-28'},when),SupplyError);
 assert.throws(()=>applySupplyOperation(initial,{...newCategory,initialQuantity:-1},when),SupplyError);
 assert.equal(initial.items.length,2);assert.equal(initial.movements.length,0);
});
test('warehouse inventory has one Add Supplies action for both categories and receipts',async()=>{
 const fs=await import('node:fs/promises');
 const ui=await fs.readFile(new URL('../company-supplies.js',import.meta.url),'utf8');
 assert.match(ui,/button\('\+ Add supplies','receive',w\.id,true\)/);
 assert.doesNotMatch(ui,/button\('\+ Add category'/);
 assert.match(ui,/Create a new supply category/);
 assert.match(ui,/Starting quantity at this location/);
 assert.match(ui,/name="scope"/);
 assert.match(ui,/op\.action='category';op\.scope=v\.scope;op\.initialQuantity=op\.quantity/);
 assert.match(ui,/dataset\.lockedItem=item\.id/);
});
