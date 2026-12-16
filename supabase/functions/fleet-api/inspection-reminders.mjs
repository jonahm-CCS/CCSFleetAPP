import {createHash,randomUUID} from 'node:crypto';
import {inspectionContext} from './inspection-context.mjs';
export function eligibleForInspection(v){
 return !!v&&!v.mergedInto&&![v.operationalState,v.condition].some(x=>/^(disposed|totalled|totaled|total loss)$/i.test(String(x||'').trim()));
}
export function inspectionReminderPreview(vehicles,drivers,inspections){
 const groups=new Map(),seen=new Set();
 for(const i of inspections.filter(i=>i.status==='Needed')){
  const v=vehicles.find(v=>v.id===i.vehicleId&&!v.mergedInto);if(!eligibleForInspection(v)||seen.has(v.id))continue;seen.add(v.id);
  const c=inspectionContext(v,drivers),area=String(v.section||'Company area not recorded').trim(),market=String(c.market).trim(),key=(area+'|'+market).toLowerCase().replace(/\s+/g,' ');
  if(!groups.has(key))groups.set(key,{area,market,vehicles:[]});
  groups.get(key).vehicles.push({id:v.id,unit:v.unitNumber,vin:v.vin,plate:v.plate,driver:c.driver,region:c.region,reported:c.reported});
 }
 const messages=[...groups.values()].sort((a,b)=>a.area.localeCompare(b.area)||a.market.localeCompare(b.market)).map(g=>{
  g.vehicles.sort((a,b)=>String(a.unit).localeCompare(String(b.unit),undefined,{numeric:true}));
  const clean=x=>String(x||'Not recorded').replace(/[\r\n|`]/g,' ').replace(/\s+/g,' ').trim();
  const rows=[['Vehicle','Plate','VIN','Driver','Region'],...g.vehicles.map(v=>['CCS '+v.unit,v.plate,v.vin,v.driver,v.region].map(clean))];
  const widths=rows[0].map((_,col)=>Math.max(...rows.map(r=>r[col].length)));
  const line=r=>'| '+r.map((v,i)=>v.padEnd(widths[i])).join(' | ')+' |';
  const table=[line(rows[0]),'|-'+widths.map(w=>'-'.repeat(w)).join('-|-')+'-|',...rows.slice(1).map(line)].join('\n');
  const notes=g.vehicles.flatMap(v=>[...(v.reported.length?['CCS '+v.unit+': other CC-reported drivers (unconfirmed): '+v.reported.map(clean).join('; ')]:[])]);
  return {...g,text:[`CCS Fleet — Inspection Reminder`,`Company area: ${clean(g.area)} | Market: ${clean(g.market)}`,`Vehicles needing inspection: ${g.vehicles.length}`,table,...notes,'Please arrange inspections and upload completion documents in Vehicle Register → Inspection Needed.','https://ccs-fleetapp.com/#inventory'].join('\n\n')};
 });
 return {channel:'fleet-management-ops',vehicleCount:seen.size,messages,fingerprint:createHash('sha256').update(JSON.stringify(messages)).digest('hex')};
}
export function queueInspectionReminder({all,put,audit,vehicles,drivers,body}){
 if(body.confirmed!==true)throw Object.assign(Error('Review the messages and confirm Send.'),{status:400});
 if(!/^[a-f0-9-]{36}$/i.test(body.id||''))throw Object.assign(Error('Reopen the reminder preview.'),{status:400});
 const prior=all('inspectionReminders').find(b=>b.id===body.id);if(prior)return prior;
 const preview=inspectionReminderPreview(vehicles,drivers,all('inspections'));
 if(body.fingerprint!==preview.fingerprint)throw Object.assign(Error('Inspection or assignment details changed. Reopen the preview before sending.'),{status:409});
 if(!preview.messages.length)throw Object.assign(Error('No vehicles need an inspection.'),{status:400});
 if(preview.messages.some(m=>m.text.length>35000))throw Object.assign(Error('A reminder group is too large for Slack. Contact the fleet administrator.'),{status:400});
 const batch={id:body.id,createdAt:new Date().toISOString(),channel:preview.channel,vehicleCount:preview.vehicleCount,messages:preview.messages.map(m=>({...m,id:randomUUID(),notification:{status:'Sending'}}))};
 put('inspectionReminders',batch);audit('Inspection reminders queued',null,`${batch.messages.length} messages for ${batch.vehicleCount} vehicles approved for #${batch.channel}.`);return batch;
}
export async function saveInspectionDelivery(db,batchId,messageId,notification){
 for(let attempt=0;attempt<4;attempt++){
  const {data:row,error}=await db.from('fleet_state').select('revision,payload').eq('id',1).single();if(error)return false;
  const batch=(row.payload.records.inspectionReminders||[]).find(b=>b.id===batchId),message=batch?.messages.find(m=>m.id===messageId);
  if(!message||message.notification.status!=='Sending')return false;message.notification=notification;
  const {error:err}=await db.rpc('fleet_commit',{expected_revision:row.revision,next_payload:row.payload});if(!err)return true;if(err.code!=='40001')return false;
 }return false;
}
