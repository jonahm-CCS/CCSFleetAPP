import {createHash,randomUUID} from 'node:crypto';
import {inspectionContext} from './inspection-context.mjs';
export function inspectionReminderPreview(vehicles,drivers,inspections){
 const groups=new Map(),seen=new Set();
 for(const i of inspections.filter(i=>i.status==='Needed')){
  const v=vehicles.find(v=>v.id===i.vehicleId&&!v.mergedInto);if(!v||seen.has(v.id))continue;seen.add(v.id);
  const c=inspectionContext(v,drivers),area=String(v.section||'Company area not recorded').trim(),market=String(c.market).trim(),key=(area+'|'+market).toLowerCase().replace(/\s+/g,' ');
  if(!groups.has(key))groups.set(key,{area,market,vehicles:[]});
  groups.get(key).vehicles.push({id:v.id,unit:v.unitNumber,vin:v.vin,plate:v.plate,driver:c.driver,region:c.region,reported:c.reported,disposed:v.operationalState==='Disposed'});
 }
 const messages=[...groups.values()].sort((a,b)=>a.area.localeCompare(b.area)||a.market.localeCompare(b.market)).map(g=>{
  g.vehicles.sort((a,b)=>String(a.unit).localeCompare(String(b.unit),undefined,{numeric:true}));
  const lines=g.vehicles.map(v=>`• CCS ${v.unit||'Not recorded'} | Plate: ${v.plate||'Not recorded'} | VIN: ${v.vin||'Not recorded'}\n  Driver: ${v.driver} | Region: ${v.region}${v.reported.length?'\n  Other CC-reported drivers (unconfirmed): '+v.reported.join('; '):''}${v.disposed?'\n  Flag: marked Disposed in the registry; still on the inspection-needed list.':''}`);
  return {...g,text:[`CCS Fleet — Inspection Reminder`,`Company area: ${g.area}`,`Market: ${g.market}`,`${g.vehicles.length} vehicle(s) need an inspection.`,...lines,'Please arrange the inspections and upload completion documents in Vehicle Register → Inspection Needed.','https://ccs-fleetapp.com/#inventory'].join('\n\n')};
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
