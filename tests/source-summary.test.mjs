import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {buildSourceSummary} from '../supabase/functions/fleet-api/source-summary.mjs';
import {sourceSummaryView} from '../source-summary-view.js';
registerHooks({resolve(specifier,context,next){if(specifier==='npm:jszip@3.10.1')specifier=new URL('../node_modules/jszip/lib/index.js',import.meta.url).href;if(specifier==='npm:xml-js@1.6.11')specifier=new URL('../node_modules/xml-js/lib/index.js',import.meta.url).href;return next(specifier,context);}});
const {handleFleet}=await import('../supabase/functions/fleet-api/engine.mjs');
test('legacy report preserves automatic and manually approved ID changes plus non-destructive attention',()=>{
 const d={id:'a',name:'Alpha',employeeId:'101'},old={...d,employeeId:'001'},archived={id:'b',name:'Beta',employeeId:'202',archived:true},missing={id:'m',name:'Missing Driver'};
 const upload={sourceId:'cc',filename:'cc.csv',acceptedAt:'2026-12-31',parsed:[{},{},{},{}],counts:{driversAdded:0},sourceUndo:[{kind:'drivers',id:'a',before:old,after:d}],decisions:{'row-1':'apply'},missingDriverIds:['m'],rows:[
  {key:'row-0',kind:'driver',targetId:'a',status:'matched',automatic:true,fields:{name:'Alpha'}},
  {key:'row-1',kind:'driver',targetId:'b',status:'changes',fields:{name:'Beta'},changes:[{field:'employeeId',before:'002',after:'202'}]},
  {key:'row-2',kind:'driver',status:'new',fields:{name:'DEMO'}},
  {key:'assignment-2',kind:'assignment',status:'blocked',driverName:'DEMO',message:'No match'},
  {key:'row-3',kind:'driver',targetId:'c',status:'matched',fields:{name:'Gamma'}}]};
 const r=buildSourceSummary(upload,{drivers:[d,archived,missing]});
 assert.equal(r.rowCount,4);assert.equal(r.driverMatches,3);assert.equal(r.employeeIdsChanged,2);assert.equal(r.archivedPreserved,1);assert.equal(r.driversAdded,0);
 assert.deepEqual(r.changes.map(c=>[c.before,c.after]),[['001','101'],['002','202']]);
 assert.equal(r.attention.length,3);assert.ok(r.attention.some(a=>a.label==='Missing Driver'));assert.equal(r.historical,true);
});
test('actual approved changes merge with preview journal; added driver not counted as existing',()=>{
 const d0={id:'a',name:'Alpha',employeeId:'001'},d1={...d0,employeeId:'101'},d2={...d1,employeeId:'102'},n={id:'n',name:'New'};
 const u={sourceId:'drivers',rows:[{kind:'insuredDriver',targetId:'a',status:'matched'},{kind:'insuredDriver',targetId:'n',status:'matched'}],insuranceUndo:{drivers:[{id:'a',before:d0,after:d1},{id:'n',before:null,after:n}]}};
 const r=buildSourceSummary(u,{drivers:[d2,n],vehicles:[],beforeDrivers:[d1,n],beforeVehicles:[]});
 assert.equal(r.employeeIdsChanged,1);assert.deepEqual(r.changes.map(c=>[c.before,c.after]),[['001','102']]);assert.equal(r.driversAdded,1);assert.equal(r.driverMatches,1);assert.equal(r.historical,false);
});
test('accepted insurance import stores receipt and GET reopens identical data',async()=>{
 const state={records:{drivers:[{id:'d',name:'Existing Driver',version:1,manualAdded:true}],vehicles:[],sources:[],uploads:[],driverEvidence:[],issues:[],evidence:[]},audit:[]};
 const job=await handleFleet(state,'/api/source-upload/jobs','POST',{sourceId:'drivers',filename:'insurance.csv',base64:Buffer.from('Name\nExisting Driver\nNew Person\n').toString('base64')});
 const saved=JSON.parse(job.body).result;
 assert.equal(saved.status,'Accepted');assert.equal(saved.summary.driverMatches,1);assert.equal(saved.summary.driversAdded,1);
 const again=JSON.parse((await handleFleet(state,'/api/source-upload/'+saved.id,'GET')).body);
 assert.deepEqual(again.summary,saved.summary);
});
test('receipt renders metrics, changes, attention and escapes untrusted source text',()=>{
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const html=sourceSummaryView({sourceId:'cc',filename:'<file>',acceptedAt:'2026-12-31',rowCount:2,driverMatches:1,employeeIdsChanged:1,driversAdded:0,changes:[{field:'employeeId',label:'<person>',before:'001',after:'101'}],attention:[{label:'Test',reason:'<blocked>'}]},{esc,fmt:s=>s,sourceTitle:'CC'});
 assert.match(html,/Employee ID updates/);assert.match(html,/Items requiring attention/);assert.match(html,/&lt;person&gt;/);assert.doesNotMatch(html,/<blocked>/);
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');assert.match(app,/View latest submission summary/);assert.match(app,/if\(u.status==='Accepted'\)\{showSourceSummary\(u\)/);assert.match(app,/await openSourceSummary\(id\)/);
});
