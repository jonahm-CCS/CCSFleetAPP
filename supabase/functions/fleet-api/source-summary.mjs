// Immutable acceptance receipts. Historical receipts use the stored undo journal
// and explicit review decisions; never infer an old value from today's register.
const driverFields=['name','employeeId','phone','email','market','role','systemRole','city','state','onboardingCompleted','canDrive','drivesCCS','reportedVin','reportedPlate'];
const vehicleFields=['assetType','unitNumber','vin','year','make','model','plate','plateState','section','serviceVehicleNumber','location','region','ownership','registrationExpiry','insuranceExpiry','odometer','odometerDate','fuelProvider','driver','condition','operationalState'];
const text=v=>v==null?'':String(v);
const isDriver=k=>k==='driver'||k==='insuredDriver';
const vehicleLabel=v=>v?.unitNumber?'CCS '+v.unitNumber+(v.vin?' · '+v.vin:''):v?.vin||v?.plate||v?.model||'Vehicle';
const recordLabel=(kind,v)=>kind==='drivers'?v?.name||'Driver':vehicleLabel(v);
const unique=arr=>new Set(arr.filter(Boolean)).size;
export function buildSourceSummary(upload,{drivers=[],vehicles=[],beforeDrivers,beforeVehicles}={}){
 const rows=upload.rows||[],decisions=upload.decisions||{},counts=upload.counts||{};
 const current={drivers:new Map(drivers.map(d=>[d.id,d])),vehicles:new Map(vehicles.map(v=>[v.id,v]))};
 const changes=new Map(),added={drivers:new Set(),vehicles:new Set()},archived=new Set();
 const putChange=(kind,id,label,field,before,after)=>{
  const key=kind+':'+id+':'+field,old=changes.get(key);
  const entry={kind,id,label,field,before:old?old.before:text(before),after:text(after)};
  if(entry.before===entry.after)changes.delete(key);else changes.set(key,entry);
 };
 const compare=(kind,id,before,after)=>{
  if(!after)return;
  if(!before){added[kind].add(id);return}
  const fields=kind==='drivers'?driverFields:vehicleFields;
  for(const field of fields)if(text(before[field])!==text(after[field]))putChange(kind,id,recordLabel(kind,after),field,before[field],after[field]);
 };
 const journal=upload.sourceUndo||[];
 for(const entry of journal)if(entry.kind==='drivers'||entry.kind==='vehicles')compare(entry.kind,entry.id,entry.before,entry.after);
 for(const entry of upload.insuranceUndo?.drivers||[])compare('drivers',entry.id,entry.before,entry.after);
 const captured=Array.isArray(beforeDrivers)&&Array.isArray(beforeVehicles);
 if(captured){
  for(const [kind,prior] of [['drivers',beforeDrivers],['vehicles',beforeVehicles]]){
   const byId=new Map(prior.map(v=>[v.id,v]));
   for(const after of current[kind].values())compare(kind,after.id,byId.get(after.id),after);
  }
 }else{
  // Legacy receipts: explicit applied changes were recorded in the accepted row.
  for(const r of rows)if(decisions[r.key]==='apply'&&r.targetId){
   const kind=isDriver(r.kind)?'drivers':'vehicles',label=current[kind].has(r.targetId)?recordLabel(kind,current[kind].get(r.targetId)):(r.fields?.name||r.driverName||r.fields?.vin||r.locator||'Record');
   for(const c of r.changes||[]){
    const field=r.kind==='assignment'?'driver':c.field;
    if((kind==='drivers'?driverFields:vehicleFields).includes(field))putChange(kind,r.targetId,label,field,c.before,r.kind==='assignment'?r.driverName||r.fields?.driver:c.after);
   }
  }
 }
 const labelFor=r=>r.kind==='assignment'?r.driverName||r.fields?.driver||r.locator:isDriver(r.kind)?r.fields?.name||current.drivers.get(r.targetId)?.name||r.locator:(r.targetId&&current.vehicles.has(r.targetId)?vehicleLabel(current.vehicles.get(r.targetId)):r.fields?.vin||r.fields?.vinSuffix||r.raw?.description||r.locator||'Source row');
 const attention=[];
 const addAttention=(label,reason,locator='',kind='review')=>attention.push({label,reason,locator,kind});
 for(const r of rows){
  const action=decisions[r.key]||'keep',label=labelFor(r),d=isDriver(r.kind)?current.drivers.get(r.targetId):null;
  if(d?.archived)archived.add(d.id);
  if(r.status==='blocked'||r.status==='unmatched')addAttention(label,r.message||'Identity needs confirmation.',r.locator,'blocked');
  else if(r.status==='new'&&action!=='add'&&!r.targetId)addAttention(label,'New record not approved; no record created.',r.locator,'not-added');
  else if(action==='ignore'||r.status==='ignored')addAttention(label,'Discrepancy ignored; existing values retained.',r.locator,'ignored');
  else if(r.kind==='assignment'&&r.assignmentConflict)addAttention(label,'Multiple driver reports for this vehicle; primary assignment retained unless explicitly approved.',r.locator,'review');
  else if(r.status==='changes'&&action!=='apply'&&!r.automatic){
   const archivedDriver=r.kind==='assignment'&&current.drivers.get(rows.find(x=>x.key===r.driverKey)?.targetId)?.archived;
   addAttention(label,archivedDriver?'Employee remains archived; assignment not applied.':r.message||'Discrepancy retained without applying changes.',r.locator,'review');
  }
 }
 for(const id of upload.missingDriverIds||[])addAttention(current.drivers.get(id)?.name||'Driver (record unavailable)','Not matched in this source; not automatically archived.','','missing');
 for(const id of upload.missingVehicleIds||[])addAttention(vehicleLabel(current.vehicles.get(id)),'Not listed in this source; not automatically disposed. Other sources may still list it.','','missing');
 const driverMatches=unique(rows.filter(r=>isDriver(r.kind)&&r.targetId&&!added.drivers.has(r.targetId)&&r.status!=='blocked').map(r=>r.targetId));
 const vehicleMatches=unique(rows.filter(r=>['vehicle','accounting','samsara'].includes(r.kind)&&r.targetId&&!added.vehicles.has(r.targetId)&&r.status!=='blocked'&&r.status!=='unmatched').map(r=>r.targetId));
 const list=[...changes.values()].filter(c=>!added[c.kind].has(c.id)).sort((a,b)=>Number(b.field==='employeeId')-Number(a.field==='employeeId')||a.label.localeCompare(b.label)||a.field.localeCompare(b.field));
 return {version:1,sourceId:upload.sourceId,filename:upload.filename,acceptedAt:upload.acceptedAt||'',rowCount:upload.parsed?.length??rows.filter(r=>r.kind!=='assignment').length,driverMatches,vehicleMatches,
  driversAdded:Math.max(counts.driversAdded||0,added.drivers.size),vehiclesAdded:Math.max(counts.vehiclesAdded||0,added.vehicles.size),employeeIdsChanged:list.filter(c=>c.field==='employeeId').length,changes:list,
  archivedPreserved:archived.size,automaticCount:rows.filter(r=>r.automatic).length,blockedCount:attention.filter(a=>a.kind==='blocked').length,attention,warnings:upload.warnings||[],historical:!captured};
}
