import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import {ISSUE_TYPES,SEVERITIES,driverSafetyStatus} from '../driver-safety.js';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8').split('\n').filter(l=>/^(async )?function (driverTenure|openDriverReport)\(/.test(l)).join('\n');
test('report selects a sole current vehicle, keeps unassigned blank, and permits historical override',async()=>{
 for(const assignments of [[{id:'v',current:true}],[]]){
 const d={id:'d',name:'Driver',version:1};const context={employeeBack:()=>{},data:{vehicles:[{id:'v',plate:'TEST'},{id:'other',plate:'OLD'}]},ISSUE_TYPES,SEVERITIES,driverSafetyStatus,esc:x=>String(x??''),fmt:x=>x,label:v=>v.id,api:async()=>({driver:d,vehicles:assignments,issues:[]}),showSmall:(title,html)=>context.html=html};
 vm.createContext(context);vm.runInContext(source,context);await vm.runInContext("openDriverReport('d')",context);
 assert.ok(context.html.includes('value="other"'));assert.equal(context.html.includes('value="v" selected'),assignments.length===1);
 }
});
