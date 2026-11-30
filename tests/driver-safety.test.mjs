import test from 'node:test';import assert from 'node:assert/strict';
import {driverSafetyStatus} from '../driver-safety.js';
import {buildDriverReport} from '../supabase/functions/fleet-api/driver-report.mjs';
test('status follows highest open severity, ignores other drivers and resolved issues',()=>{
 const a={driverId:'d',status:'Open',severity:'low'},b={...a,severity:'medium'},c={...a,severity:'high'};
 assert.equal(driverSafetyStatus('d'), 'green');assert.equal(driverSafetyStatus('d',[a]),'green');assert.equal(driverSafetyStatus('d',[a,b]),'yellow');assert.equal(driverSafetyStatus('d',[a,b,c]),'red');c.status='Resolved';assert.equal(driverSafetyStatus('d',[a,b,c]),'yellow');b.status='Resolved';assert.equal(driverSafetyStatus('d',[a,b,c]),'green');assert.equal(driverSafetyStatus('other',[a,b,c]),'green');
});
test('report counts distinct vehicles across full audit, excludes issue records and repeated vehicle snapshots',()=>{
 const driver={id:'d',createdAt:'2026-01-01'},v={id:'v',vin:'VIN',driverId:'d'},old={id:'old',vin:'OLD',driverId:'d'};
 const audit=[{vehicleId:'old',before:old,time:'2026-02-01'},{vehicleId:'old',after:old,time:'2026-03-01'},{before:{id:'issue',driverId:'d'},time:'2026-04-01'}];
 const r=buildDriverReport(driver,[v,old],audit,[]);assert.equal(r.vehicles.length,2);assert.equal(r.firstRecordedAt,'2026-01-01');assert.equal(r.driverSince,null);
 assert.equal(buildDriverReport({...driver,archived:true},[v],[],[]).vehicles[0].current,false);
});
