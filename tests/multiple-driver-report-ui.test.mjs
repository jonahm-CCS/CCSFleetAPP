import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {multipleDriverVehicles} from '../supabase/functions/fleet-api/driver-links.mjs';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const vinA='1N6ED1CL3SN623394',vinB='1N6ED1CLXTN624737';
const vehicles=[{id:'a',unitNumber:'0094',vin:vinA,plate:'LKR-8457',driverId:'one',driver:'One'},{id:'b',unitNumber:'0068',vin:vinB,plate:'DFZ-3484',driverId:'three',driver:'Three'}];
const drivers=[{id:'one',name:'One',employeeId:'0001',reportedVin:vinA,reportedPlate:'LKR8457'},{id:'two',name:'Two',employeeId:'0002',reportedVin:vinA,reportedPlate:'DFZ3484'},{id:'three',name:'Three',reportedVin:vinB,reportedPlate:'DFZ3484'},{id:'archived',name:'Archived',reportedVin:vinA,archived:true}];
function context(){
 const c={multipleDriverVehicles,data:{vehicles,drivers,sources:[],driverEvidence:[]},getV:id=>vehicles.find(v=>v.id===id),label:v=>'CCS '+v.unitNumber,esc:x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),badge:(x)=>String(x),small:{classList:{add(){}}}};
 c.showSmall=(title,html)=>{c.title=title;c.html=html};
 vm.createContext(c);vm.runInContext(source.slice(source.indexOf('function multipleReportsFor('),source.indexOf('function driverHasVehicle(')),c);return c;
}
test('a driver reporting two conflicting assets gets a separate clickable badge for each',()=>{const c=context();const html=vm.runInContext("driverCheckBadges(data.drivers[1],driverChecks(data.drivers[1]))",c);assert.match(html,/data-multiple-driver-report="a".*Multiple drivers report CCS 0094/);assert.match(html,/data-multiple-driver-report="b".*Multiple drivers report CCS 0068/);assert.match(html,/VIN \/ plate discrepancy/);assert.match(source,/driverCheckBadges\(d,check,groups\)/);});
test('clicked vehicle shows only its reporting drivers, match basis, registry assignments and master driver',()=>{const c=context();vm.runInContext("multipleDriverReportModal('a')",c);assert.match(c.title,/0094/);assert.match(c.html,/2 active drivers/);assert.match(c.html,/data-edit-driver="one">One/);assert.match(c.html,/data-edit-driver="two">Two/);assert.doesNotMatch(c.html,/data-edit-driver="three"|data-edit-driver="archived"/);assert.match(c.html,/VIN \+ plate/);assert.match(c.html,/VIN only/);assert.match(c.html,/Assigned to this vehicle/);assert.match(c.html,/Current confirmed assignment<\/small><strong>One/);vm.runInContext("multipleDriverReportModal('b')",c);assert.match(c.html,/data-edit-driver="three">Three/);assert.match(c.html,/Plate only/);assert.doesNotMatch(c.html,/data-edit-driver="one"/);});
