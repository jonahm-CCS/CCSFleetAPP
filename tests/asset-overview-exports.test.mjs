import test from 'node:test';
import assert from 'node:assert/strict';
import {supplyInventoryRows,supplyInventoryCsv,supplyHistoryRows,supplyDeliveryCsv} from '../company-supplies.js';
import {deviceOverview,suppliesOverview,loadOverviewSummaries,protectedAssetCards} from '../asset-overview.js';
const fixture=()=>({
 regions:[{id:'r1',name:'Region One'},{id:'r2',name:'Region Two'}],
 warehouses:[{id:'w1',regionId:'r1',name:'Warehouse One',kind:'Warehouse',access:'NEVER EXPORT'},{id:'w2',regionId:'r1',name:'Office Two',kind:'Office'},{id:'w3',regionId:'r2',name:'Warehouse Three',kind:'Warehouse'}],
 items:[
  {id:'i1',warehouseId:'w1',name:'Trash bags',quantity:2,unitCostCents:200,inventoryValueCents:300,lowStock:2,verified:true},
  {id:'i2',warehouseId:'w2',name:'=Vest',quantity:0,unitCostCents:700,lowStock:3,verified:false,placeholder:true,categoryId:'c'},
  {id:'i3',warehouseId:'w3',name:'Can',quantity:8,unitCostCents:2500,lowStock:1,verified:true}
 ],movements:[
  {id:'d1',warehouseId:'w1',warehouseName:'Warehouse One',regionId:'r1',kind:'Delivery',destinationType:'Property',property:'Oak Ridge',address:'123 Oak',date:'2026-12-27',createdAt:'2026-12-27T15:00Z',actor:'Example',lines:[{name:'Trash bags',quantity:2,unitCostCents:150,lineValueCents:300}]},
  {id:'d2',warehouseId:'w2',warehouseName:'Office Two',regionId:'r1',kind:'Delivery',destinationType:'CCS location',destinationWarehouseId:'w3',destinationName:'Warehouse Three',address:'Example',date:'2026-12-28',createdAt:'2026-12-28T15:00Z',lines:[{name:'Vest',quantity:1,unitCostCents:700}]},
  {id:'d3',warehouseId:'w3',warehouseName:'Warehouse Three',regionId:'r2',kind:'Delivery',destinationType:'Property',property:'Pine Grove',date:'2026-12-28',createdAt:'2026-12-28T16:00Z',lines:[{name:'Can',quantity:1,unitCostCents:2500}]},
  {id:'receipt',warehouseId:'w1',regionId:'r1',kind:'Receipt',date:'2026-12-28',createdAt:'2026-12-28T18:00Z',lines:[{name:'Trash bags',quantity:2}]}
 ]
});
test('inventory export applies all, region and individual warehouse/office scopes including zero placeholders',()=>{
 const s=fixture();
 assert.equal(supplyInventoryRows(s).length,3);
 assert.equal(supplyInventoryRows(s,{regionId:'r1'}).length,2);
 assert.deepEqual(supplyInventoryRows(s,{warehouseId:'w2'}).map(r=>r.item.id),['i2']);
 assert.equal(supplyInventoryRows(s,{regionId:'r2',warehouseId:'w1'}).length,0);
 const csv=supplyInventoryCsv(s,{regionId:'r1'});
 assert.ok(csv.includes('Expected / not counted'));assert.ok(csv.includes("'=Vest"));
 assert.ok(csv.includes('"2","2.00","3.00"'));assert.ok(!csv.includes('Warehouse Three'));
 assert.ok(!csv.includes('NEVER EXPORT'));assert.ok(!csv.includes('access'));
 assert.equal(supplyInventoryCsv(s,{warehouseId:'does-not-exist'}).split('\r\n').length,1);
});
test('delivery export matches source location, region, search and excludes receipts; transfer counted only at source',()=>{
 const s=fixture();
 assert.equal(supplyHistoryRows(s).length,3);
 assert.deepEqual(supplyHistoryRows(s,{regionId:'r1'}).map(d=>d.id),['d2','d1']);
 assert.deepEqual(supplyHistoryRows(s,{warehouseId:'w3'}).map(d=>d.id),['d3']);
 assert.deepEqual(supplyHistoryRows(s,{regionId:'r1',search:'oak'}).map(d=>d.id),['d1']);
 assert.deepEqual(supplyHistoryRows(s,{warehouseId:'w1',deliveries:false}).map(d=>d.id),['receipt']);
 const csv=supplyDeliveryCsv(supplyHistoryRows(s,{warehouseId:'w2'}),s.regions);
 assert.ok(csv.includes('Warehouse Three'));assert.ok(csv.includes('Office Two'));assert.ok(!csv.includes('Oak Ridge'));assert.ok(!csv.includes('Pine Grove'));
});
test('device overview contains counts, no credentials, and cross-module inventory values are accurate',()=>{
 const records=[{status:'Active',fields:{'What Type of Tech?':'Phone','Assigned User':'Employee','PW':'SECRET'}},{status:'Inactive',fields:{'What Type of Tech?':'Computer'}},{status:'Active',fields:{}},{status:'Unknown',fields:{}}];
 const d=deviceOverview(records);assert.equal(d.total,4);assert.equal(d.active,2);assert.equal(d.activeUnassigned,1);assert.equal(d.unassigned,3);assert.equal(d.typeMissing,2);assert.ok(!JSON.stringify(d).includes('SECRET'));
 const s=suppliesOverview(fixture());assert.equal(s.units,10);assert.equal(s.value,20300);assert.equal(s.expected,1);assert.equal(s.low,1);assert.equal(s.deliveries,3);assert.equal(s.transfers,1);assert.equal(s.externalDeliveries,2);assert.equal(s.byRegion[0].value,300);assert.equal(s.byRegion[0].expected,1);assert.ok(!JSON.stringify(s).includes('NEVER EXPORT'));
});
test('unavailable private module is not represented as zero; locked summary renders no data',async()=>{
 const snapshot=await loadOverviewSummaries({loadDevices:()=>{throw Error('Not authorized')},loadSupplies:()=>fixture()});
 assert.equal(snapshot.devices,null);assert.equal(snapshot.supplies.units,10);
 const locked=protectedAssetCards(null,String);
 assert.match(locked,/Unlock workspace/);assert.doesNotMatch(locked,/Warehouse Three|Region One|\$203/);
 const partial=protectedAssetCards(snapshot,String);assert.match(partial,/Unavailable/);assert.match(partial,/Region One/);assert.match(partial,/\$203\.00|\$203/);
 const loaded=await loadOverviewSummaries({loadDevices:()=>[],loadSupplies:()=>{throw Error('Not authorized')}});
 assert.equal(loaded.devices.total,0);assert.equal(loaded.supplies,null);
});

test('company-wide asset total combines fleet dollars with device and supply cents exactly and counts recorded units',async()=>{
 const {totalAssetSummary,totalAssetCards}=await import('../asset-overview.js');
 const fleet=[{amount:20000.25,estimated:false},{amount:1250.50,estimated:true},{amount:null,estimated:true}];
 const snapshot={devices:{total:91,priced:50,unpriced:41,valueCents:2224806},supplies:{units:12,value:8050,expected:20}};
 const total=totalAssetSummary(fleet,snapshot);
 assert.equal(total.complete,true);
 assert.equal(total.valueCents,4357931);
 assert.equal(total.count,106);
 assert.equal(total.fleet.priced,2);
 assert.equal(total.fleet.unpriced,1);
 assert.equal(total.unpricedAssets,42);
 const html=totalAssetCards(fleet,snapshot);
 assert.match(html,/Total known asset value/);assert.match(html,/\$43,579\.31/);
 assert.match(html,/50 of 91 records priced/);assert.match(html,/12 recorded units/);
 assert.match(html,/data-nav="devices"/);assert.match(html,/data-nav="supplies"/);
 assert.doesNotMatch(html,/Unlock full asset total/);
});
test('locked or unavailable private inventories never display their value as zero or present a full company total',async()=>{
 const {totalAssetSummary,totalAssetCards}=await import('../asset-overview.js');
 const fleet=[{amount:100,estimated:false}];
 const locked=totalAssetSummary(fleet,null);
 assert.equal(locked.complete,false);assert.equal(locked.count,1);assert.equal(locked.valueCents,10000);
 const html=totalAssetCards(fleet,null);
 assert.match(html,/Known asset value · partial/);assert.match(html,/devices and supplies locked/);assert.match(html,/Unlock full asset total/);
 assert.doesNotMatch(html,/\$0\.00/);
 const partial=totalAssetCards(fleet,{devices:null,supplies:{units:0,value:0,expected:16}});
 assert.match(partial,/devices unavailable/);assert.match(partial,/Refresh inventory/);assert.match(partial,/\$0\.00/);
});
