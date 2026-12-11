import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
registerHooks({resolve(s,c,next){if(s==='npm:jszip@3.10.1')s=new URL('../node_modules/jszip/lib/index.js',import.meta.url).href;if(s==='npm:xml-js@1.6.11')s=new URL('../node_modules/xml-js/lib/index.js',import.meta.url).href;return next(s,c);}});
const {handleFleet}=await import('../supabase/functions/fleet-api/engine.mjs');
const {seedFromSnapshot}=await import('../scripts/seed-from-snapshot.mjs');
import {matchExistingDrivers} from '../supabase/functions/fleet-api/driver-matching.mjs';
import {multipleDriverVehicles} from '../supabase/functions/fleet-api/driver-links.mjs';
const seed=()=>seedFromSnapshot(JSON.parse(readFileSync(new URL('../snapshot.json',import.meta.url))));
const request=async(s,path,method='GET',body)=>JSON.parse((await handleFleet(s,path,method,body)).body);
const preview=(s,rows)=>request(s,'/api/source-upload/jobs','POST',{sourceId:'cc',filename:'review.csv',base64:Buffer.from('Name,Employee ID,Role,VIN,License Plate #\n'+rows.join('\n')+'\n').toString('base64')});
test('existing employees: ID precedence, active alias, archived-only, voided and ambiguous records',()=>{
 const a={id:'a',name:'Terrance Chambers JR',aliases:['Terrance Chambers']},b={id:'b',name:'Chambers, Terrance',archived:true};
 assert.deepEqual(matchExistingDrivers([a,b],{name:'Terrance Chambers'}),[a]);
 assert.deepEqual(matchExistingDrivers([b],{name:'Terrance Chambers'}),[b]);
 assert.deepEqual(matchExistingDrivers([{...a,employeeId:'002'}, {...b,employeeId:'001'}],{name:'Terrance Chambers',employeeId:'001'}).map(d=>d.id),['b']);
 assert.deepEqual(matchExistingDrivers([{...a,voidedByUpload:'bad'}],{name:'Terrance Chambers'}),[]);
 assert.equal(matchExistingDrivers([a,{...b,archived:false}],{name:'Terrance Chambers'}).length,2);
});
test('CC upload matches active alias beside archived duplicate; archived-only is never new or restored',async()=>{
 const s=seed();s.records.drivers.push({id:'active-test',name:'Terrance Chambers JR',aliases:['Terrance Chambers'],manualAdded:true,version:1},{id:'archive-test',name:'Chambers, Terrance',archived:true,version:1},{id:'archive-only',name:'Archived Person',employeeId:'099',archived:true,version:1});
 const p=(await preview(s,['Terrance Chambers,088,Technician,,','Archived Person,099,Supervisor,,','Genuinely New,077,Technician,,'])).result;
 assert.equal(p.rows[0].targetId,'active-test');assert.equal(p.rows[0].automatic,true);
 assert.equal(p.rows[1].targetId,'archive-only');assert.notEqual(p.rows[1].status,'new');
 assert.equal(p.rows[2].status,'new');
 await request(s,'/api/source-upload/commit','POST',{uploadId:p.id,confirmed:true,decisions:{'row-2':'add'}});
 assert.equal(s.records.drivers.filter(d=>d.name==='Genuinely New').length,1);assert.equal(s.records.drivers.find(d=>d.id==='archive-only').archived,true);
});
test('conflicting CC claims allow one reviewed replacement, clear prior vehicle, retain audit and normalized plates',async()=>{
 const s=seed();await request(s,'/api/bootstrap');
 const vs=s.records.vehicles.filter(v=>!v.mergedInto&&v.section!=='Services'&&!v.isServiceVehicle&&v.operationalState!=='Disposed');const [v,old]=vs;
 const plain=v.plate.replace(/[^A-Za-z0-9]/g,'');const hyphenated=plain.slice(0,3)+'-'+plain.slice(3);v.driverId='old-driver';v.driver='Previous Driver';old.driverId='new-driver';old.driver='Chosen Driver';
 s.records.drivers.push({id:'old-driver',name:'Previous Driver',employeeId:'09990',manualAdded:true,version:1},{id:'new-driver',name:'Chosen Driver',employeeId:'09991',manualAdded:true,version:1});
 const p=(await preview(s,[`Previous Driver,09990,District Porter,${v.vin},${plain}`,`Chosen Driver,09991,District Porter,${v.vin},${hyphenated}`])).result;
 const a=p.rows.find(r=>r.key==='assignment-1');assert.equal(a.status,'matched',JSON.stringify(p.rows));assert.equal(a.automatic,true);assert.equal(s.records.vehicles.find(x=>x.id===v.id).driverId,'old-driver');assert.equal(a.assignmentConflict,true);assert.deepEqual(a.checks,[]);
 await assert.rejects(()=>request(s,'/api/source-upload/commit','POST',{uploadId:p.id,confirmed:true,decisions:{'assignment-0':'apply','assignment-1':'apply'}}),/Two selected assignments/);
 await request(s,'/api/source-upload/commit','POST',{uploadId:p.id,confirmed:true,decisions:{'assignment-1':'apply'}});
 assert.equal(s.records.vehicles.find(x=>x.id===v.id).driverId,'new-driver');assert.equal(s.records.vehicles.find(x=>x.id===old.id).driverId,'');
 assert.equal(s.records.drivers.find(x=>x.id==='old-driver').assignmentOverride,true);
 assert.equal(s.records.drivers.find(x=>x.id==='new-driver').assignmentOverride,true);
});
test('multiple-driver metric counts vehicles, ignores hyphens, archived people and shared Services vehicles',()=>{
 const ds=[{id:'a',reportedPlate:'ABC-123'},{id:'b',reportedPlate:'abc123',assignmentOverride:true},{id:'c',reportedPlate:'DEF123',archived:true},{id:'d',reportedPlate:'DEF123'}];
 assert.deepEqual(multipleDriverVehicles([{id:'v',plate:'ABC123'},{id:'w',plate:'DEF-123'}],ds),[{vehicleId:'v',driverIds:['a','b']}]);
 assert.deepEqual(multipleDriverVehicles([{id:'v',plate:'ABC123',section:'Services'}],ds),[]);
});
test('new drivers render together with bulk approval and individual named decisions',()=>{
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8'),c={esc:x=>String(x??'')};vm.createContext(c);vm.runInContext(app.split('\n').find(l=>l.startsWith('function newDriverApprovalList(')),c);
 c.u={rows:[{key:'row-1',kind:'driver',status:'new',fields:{name:'New One',employeeId:'001'}},{key:'row-2',kind:'driver',status:'new',fields:{name:'New Two',employeeId:'002'}},{key:'row-3',kind:'driver',status:'matched',fields:{name:'Existing Person'}}]};
 const html=vm.runInContext('newDriverApprovalList(u)',c);assert.match(html,/New drivers \(2\)/);assert.match(html,/Approve all new drivers/);assert.match(html,/name="row-1"/);assert.match(html,/name="row-2"/);assert.ok(!html.includes('Existing Person'));
});
test('same name with different employee ID requires review instead of overwriting identity',async()=>{
 const s=seed();s.records.drivers.push({id:'different-id',name:'Identity Guard',employeeId:'001',manualAdded:true,version:1});
 const p=(await preview(s,['Identity Guard,002,District Porter,,'])).result;
 assert.equal(p.rows[0].status,'blocked');assert.equal(s.records.drivers.find(d=>d.id==='different-id').employeeId,'001');
});
test('metric counts distinct vehicles and filters their participating drivers',()=>{
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const c={multipleDriverVehicles,driverArchiveView:false,safetyFilter:'',driverSectionFilter:'',driverArea:'',driverSearch:'',driverCheckFilter:'multiple',driverSortKey:'name',driverSortDirection:'asc',driverListed:()=>true,needsCCReview:()=>false,driverChecks:()=>[],driverHasVehicle:()=>true,data:{vehicles:[{id:'v',plate:'AB123'}],drivers:[{id:'a',name:'One',reportedPlate:'AB-123'},{id:'b',name:'Two',reportedPlate:'AB123'},{id:'c',name:'Other'}]}};
 vm.createContext(c);vm.runInContext(app.split('\n').filter(l=>/^function (filteredDrivers|driverCheckCards)\(/.test(l)).join('\n'),c);
 assert.equal(vm.runInContext('filteredDrivers().length',c),2);const html=vm.runInContext('driverCheckCards()',c);assert.match(html,/data-driver-check-card="multiple" aria-pressed="true"><span>Vehicles reported by multiple drivers<\/span><strong>1<\/strong>/);
});
test('approving a new driver automatically fills their uniquely matched blank vehicle',async()=>{
 const s=seed();await request(s,'/api/bootstrap');const v=s.records.vehicles.find(v=>!v.mergedInto&&v.section!=='Services'&&!v.isServiceVehicle&&v.operationalState!=='Disposed');v.driverId='';v.driver='';
 const p=(await preview(s,[`New Assignment Person,09981,District Porter,${v.vin},${v.plate}`])).result;
 const row=p.rows.find(r=>r.kind==='assignment');assert.equal(row.automatic,true);assert.match(row.message,/new driver is approved/);
 await request(s,'/api/source-upload/commit','POST',{uploadId:p.id,confirmed:true,decisions:{'row-0':'add'}});
 const d=s.records.drivers.find(d=>d.employeeId==='09981');assert.ok(d);assert.equal(s.records.vehicles.find(x=>x.id===v.id).driverId,d.id);
});
test('different VIN and plate vehicle matches remain blocked and cannot auto assign',async()=>{
 const s=seed();await request(s,'/api/bootstrap');const vs=s.records.vehicles.filter(v=>!v.mergedInto&&v.section!=='Services'&&!v.isServiceVehicle&&v.operationalState!=='Disposed');const [a,b]=vs;
 s.records.drivers.push({id:'conflict-test',name:'Identifier Conflict',employeeId:'09982',manualAdded:true,version:1});
 const p=(await preview(s,[`Identifier Conflict,09982,District Porter,${a.vin},${b.plate}`])).result;
 const row=p.rows.find(r=>r.kind==='assignment');assert.equal(row.status,'blocked');assert.ok(!row.automatic);assert.ok(!s.records.vehicles.some(v=>v.driverId==='conflict-test'));
});
