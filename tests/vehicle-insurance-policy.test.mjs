import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {vehicleInsuranceSatisfied,vehicleInsuranceFields,applyVehicleInsurancePolicy,isRetiredInsuranceIssue} from '../supabase/functions/fleet-api/vehicle-insurance-policy.mjs';
registerHooks({resolve(s,c,next){if(s==='npm:jszip@3.10.1')s=new URL('../node_modules/jszip/lib/index.js',import.meta.url).href;if(s==='npm:xml-js@1.6.11')s=new URL('../node_modules/xml-js/lib/index.js',import.meta.url).href;return next(s,c);}});
const {handleFleet}=await import('../supabase/functions/fleet-api/engine.mjs');
const fixture=()=>({records:{
 vehicles:[{id:'active',unitNumber:'0001',vin:'',model:'Test vehicle',section:'Valet',version:8,operationalState:'Available',checks:{insurance:false},insuranceExpiry:'2027-01-01'},{id:'trailer',unitNumber:'0002',assetType:'Trailer',vin:'',model:'Trailer',section:'Valet',version:2,operationalState:'Unknown'},{id:'disposed',unitNumber:'0003',vin:'',section:'Valet',version:4,operationalState:'Disposed'},{id:'duplicate',unitNumber:'0004',mergedInto:'active',version:1,section:'Valet'}],
 sources:[{id:'emc',name:'EMC vehicle insurance',status:'Loaded',lastAcceptedUploadId:'old-emc',lastUploadedAt:'2026-10-15',rowCount:1},{id:'drivers',name:'Insured driver list',status:'Loaded',lastAcceptedUploadId:'insured-drivers'}],
 uploads:[{id:'old-emc',sourceId:'emc',status:'Accepted',filename:'historic.docx',rows:[],storagePath:'old-file'},{id:'insured-drivers',sourceId:'drivers',status:'Accepted',rows:[]},{id:'pending-emc',sourceId:'emc',status:'Pending review',rows:[]}],
 issues:[
 {id:'old-policy',vehicleId:'active',field:'insurance',message:'Not listed by exact VIN in supplied EMC list',status:'Open'},
 {id:'old-presence',vehicleId:'active',field:'sourcePresence',uploadId:'old-emc',message:'Not present in latest source upload',status:'Open'},
 {id:'vin',vehicleId:'active',field:'vin',uploadId:'old-emc',message:'Possible duplicate / VIN conflict',status:'Open'},
 {id:'actual-policy',vehicleId:'active',field:'insurance',message:'Policy document expired',status:'Open'},
 {id:'other-source',vehicleId:'trailer',field:'sourcePresence',sourceId:'samsara',message:'Not present in latest source upload',status:'Open'}
 ],
 evidence:[{id:'emc-evidence',sourceId:'emc',vehicleId:'trailer',uploadId:'old-emc',raw:{description:'historical record'}}],
 documents:[{id:'insurance-card',scope:'plate-state-insurance',category:'Insurance',filename:'insurance.pdf'}],
 drivers:[]
},audit:[]});
const deps=s=>({all:k=>structuredClone(s.records[k]||[]),put:(k,v)=>{const rows=s.records[k]??=[];const i=rows.findIndex(x=>x.id===v.id);if(i<0)rows.push(v);else rows[i]=v;},audit:(action,v,note)=>s.audit.push({action,note})});
test('every current vehicle and trailer is satisfied by register policy; disposed / merged are not applicable',()=>{
 const s=fixture();assert.deepEqual(s.records.vehicles.map(v=>vehicleInsuranceSatisfied(v)),[true,true,false,false]);
 assert.equal(vehicleInsuranceFields(s.records.vehicles[0]).vehicleInsuranceStatus,'Satisfied');
 assert.equal(vehicleInsuranceFields(s.records.vehicles[2]).vehicleInsuranceStatus,'Not applicable');
 assert.equal(vehicleInsuranceFields({id:'future',operationalState:'Available'}).vehicleInsuranceStatus,'Satisfied');
});
test('retire EMC upload and resolve only obsolete roster comparisons, idempotently preserve history, actual checks, drivers and documents',()=>{
 const s=fixture(),before=structuredClone(s);
 assert.deepEqual(applyVehicleInsurancePolicy(deps(s),'2026-12-28T16:00:00Z'),{retired:true,closed:2});
 assert.equal(s.records.sources[0].status,'Retired');assert.equal(s.records.sources[0].lastAcceptedUploadId,'old-emc');
 assert.deepEqual(s.records.sources[1],before.records.sources[1]);
 assert.deepEqual(s.records.uploads,before.records.uploads);assert.deepEqual(s.records.documents,before.records.documents);assert.deepEqual(s.records.evidence,before.records.evidence);assert.deepEqual(s.records.vehicles,before.records.vehicles);
 assert.equal(s.records.issues.find(i=>i.id==='old-policy').status,'Resolved');assert.equal(s.records.issues.find(i=>i.id==='old-presence').status,'Resolved');
 for(const id of ['vin','actual-policy','other-source'])assert.equal(s.records.issues.find(i=>i.id===id).status,'Open');
 assert.deepEqual(applyVehicleInsurancePolicy(deps(s)),{retired:false,closed:0});assert.equal(s.audit.length,1);
});
test('bootstrap exposes registry status, driver source stays available and legacy EMC new, recheck and commit requests are rejected',async()=>{
 const state=fixture(),response=await handleFleet(state,'/api/bootstrap','GET',{}),boot=JSON.parse(response.body);
 assert.equal(boot.vehicles.find(v=>v.id==='active').vehicleInsuranceStatus,'Satisfied');
 assert.equal(boot.vehicles.find(v=>v.id==='trailer').vehicleInsuranceStatus,'Satisfied');
 assert.equal(boot.vehicles.find(v=>v.id==='disposed').vehicleInsuranceStatus,'Not applicable');
 assert.equal(boot.vehicles.find(v=>v.id==='active').checks.insurance,false);
 assert.ok(boot.sourceTypes.drivers);assert.ok(!boot.sourceTypes.emc);
 assert.equal(boot.sources.find(s=>s.id==='emc').status,'Retired');
 assert.equal(boot.issues.find(i=>i.id==='old-policy').status,'Resolved');
 for(const [url,b] of [['/api/source-upload/preview',{sourceId:'emc',filename:'legacy.docx',base64:'eA=='}],['/api/source-upload/jobs',{uploadId:'pending-emc'}],['/api/source-upload/commit',{uploadId:'pending-emc',confirmed:true}]])await assert.rejects(()=>handleFleet(state,url,'POST',b),e=>e.status===410);
 assert.ok(state.records.uploads.find(u=>u.id==='old-emc'));
});
test('application removes EMC upload and comparison from the registry and keeps driver insurance and historical evidence',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 assert.doesNotMatch(app,/sourceState\(v,'emc'\)/);
 assert.match(app,/\['Driver insurance uploads','green',\['drivers'\]\]/);
 assert.match(app,/vehicleInsuranceSatisfied\(v\)\?'<span class="badge green"/);
 assert.match(app,/\['insurance-satisfied','Vehicle insurance satisfied'/);
 assert.match(app,/\['insurance-satisfied','Insurance satisfied'/);
 assert.match(app,/isRetiredInsuranceSource\(sourceId\)/);
 assert.match(app,/\.\.\.vehicleInsuranceFields\(v\)/);
 assert.match(app,/stateCardsView\(\)/);
});
