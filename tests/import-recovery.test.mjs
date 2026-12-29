import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import {previewWithRecovery} from '../source-upload-recovery.js';
registerHooks({resolve(specifier,context,next){if(specifier==='npm:jszip@3.10.1')specifier=new URL('../node_modules/jszip/lib/index.js',import.meta.url).href;if(specifier==='npm:xml-js@1.6.11')specifier=new URL('../node_modules/xml-js/lib/index.js',import.meta.url).href;return next(specifier,context);}});
const {handleFleet}=await import('../supabase/functions/fleet-api/engine.mjs');
const {sameDriverName,createDriverNameMatcher}=await import('../supabase/functions/fleet-api/insurance-drivers.mjs');
const body={sourceId:'drivers',filename:'roster.csv',base64:Buffer.from('Name\nTest Driver\n').toString('base64')};
const hash=createHash('sha256').update(Buffer.from(body.base64,'base64')).digest('hex');
const fail=()=>Object.assign(Error('CPU limit'),{status:546});
test('interrupted upload recovers exact saved source without repeating original request',async()=>{
 const calls=[];const result=await previewWithRecovery(body,async(path,method,payload)=>{
  calls.push(path);
  if(path.endsWith('/jobs'))throw fail();
  if(path.endsWith('/status')){assert.deepEqual(payload,{sourceId:'drivers',hash});return {status:'Accepted',id:'approved'};}
  return {id:'approved',status:'Accepted'};
 });
 assert.equal(result.id,'approved');
 assert.deepEqual(calls,['/api/source-upload/jobs','/api/source-upload/status','/api/source-upload/approved']);
});
test('if not saved or status unavailable, do not claim success or reupload',async()=>{
 for(const status of ['Not found','Other pending review','unavailable']){
  let requests=0;
  await assert.rejects(()=>previewWithRecovery(body,async(path)=>{requests++;if(path.endsWith('/jobs')||status==='unavailable')throw fail();return {status};}),/stopped before|different report|could not be confirmed/);
  assert.equal(requests,2);
 }
});
test('status uses exact hash and source and has no side effects',async()=>{
 const state={records:{sources:[{id:'drivers',lastAcceptedUploadId:'a',pendingUploadId:'b'}],uploads:[{id:'a',status:'Accepted',hash,filename:'old.csv'},{id:'b',status:'Pending review',hash:'f'.repeat(64),filename:'pending.csv'}]},audit:[]};
 const before=structuredClone(state);
 const req=async h=>JSON.parse((await handleFleet(state,'/api/source-upload/status','POST',{sourceId:'drivers',hash:h})).body);
 assert.equal((await req(hash)).status,'Accepted');
 assert.equal((await req('f'.repeat(64))).status,'Pending review');
 assert.equal((await req('d'.repeat(64))).status,'Other pending review');
 assert.deepEqual(state,before);
});
test('cached matcher preserves known name, middle initial, alias and archived matching',()=>{
 const matches=createDriverNameMatcher();const d={name:'Robert J Gladden',aliases:['Matt Gladden'],archived:true};
 for(const n of ['Gladden, Robert J','Robert James Gladden','Matt Gladden','Other Name']){
  assert.equal(matches(d,n),[d.name,...d.aliases].some(x=>sameDriverName(x,n)));
 }
});
test('large insurance roster comparison preserves source and driver behavior',async()=>{
 const letters=n=>String.fromCharCode(65+Math.floor(n/26))+String.fromCharCode(65+n%26);
 const drivers=Array.from({length:365},(_,i)=>({id:'d'+i,name:'Employee '+letters(i),version:1,manualAdded:true,archived:i===5}));
 const state={records:{drivers,vehicles:[],sources:[],uploads:Array.from({length:24},(_,i)=>({id:'old'+i,sourceId:'drivers',status:'Accepted',raw:'x'.repeat(250000)})),driverEvidence:[],issues:[],evidence:[]},audit:[]};
 const names=drivers.slice(0,118).map(d=>d.name).concat('New Distinct Person');
 const payload={sourceId:'drivers',filename:'large.csv',base64:Buffer.from('Name\n'+names.join('\n')+'\n').toString('base64')};
 const start=performance.now();
 const r=JSON.parse((await handleFleet(state,'/api/source-upload/jobs','POST',payload)).body).result;
 assert.equal(r.status,'Accepted');assert.equal(r.rows.length,119);assert.equal(r.automaticCount,119);
 assert.equal(state.records.drivers.length,366);assert.equal(state.records.drivers.find(d=>d.id==='d5').archived,true);
 assert.equal(r.insuranceComparison.matchedIds.length,118);
 assert.ok(performance.now()-start<5000);
});
