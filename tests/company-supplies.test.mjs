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
 assert.throws(()=>applySupplyOperation(s,{...add,requestId:'in-office',warehouseId:'office-one'},when),SupplyError);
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
test('Company Supplies is wired into Fleet navigation and clears its session on leaving',async()=>{
 const fs=await import('node:fs/promises');
 const app=await fs.readFile(new URL('../app.js',import.meta.url),'utf8');
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(app,/\['supplies','▦','Company Supplies'\]/);
 assert.match(app,/supplies:supplies\.page/);
 assert.match(app,/if\(page!=='supplies'\)supplies\.lock\(\)/);
 assert.match(app,/API_BASE\.replace\('fleet-api','company-supplies'\)/);
 assert.match(html,/company-supplies\.css/);
});
