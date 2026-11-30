// Use the full audit history, not the truncated activity feed, and match driver IDs only.
export function buildDriverReport(driver,vehicles,audit,issues){
 const assigned=new Map();const seen=[];
 for(const event of audit||[])for(const snapshot of [event.before,event.after]){
  if(!snapshot||!event.vehicleId||snapshot.id!==event.vehicleId||snapshot.driverId!==driver.id)continue;
  const vehicle=vehicles.find(v=>v.id===snapshot.id)||snapshot;
  const key=String(vehicle.vin||snapshot.vin||snapshot.id).toUpperCase();
  if(!assigned.has(key))assigned.set(key,{id:vehicle.id,unitNumber:vehicle.unitNumber,vin:vehicle.vin,plate:vehicle.plate,firstRecordedAt:null,current:false});
  const date=event.time;
  if(date&&!isNaN(Date.parse(date))){seen.push(date);const row=assigned.get(key);if(!row.firstRecordedAt||date<row.firstRecordedAt)row.firstRecordedAt=date;}
 }
 for(const v of vehicles.filter(v=>v.driverId===driver.id&&!v.mergedInto)){
  const key=String(v.vin||v.id).toUpperCase(),existing=assigned.get(key);
  assigned.set(key,{...existing,id:v.id,unitNumber:v.unitNumber,vin:v.vin,plate:v.plate,current:!driver.archived&&v.operationalState!=='Disposed',firstRecordedAt:existing?.firstRecordedAt||null});
 }
 if(driver.createdAt&&!isNaN(Date.parse(driver.createdAt)))seen.push(driver.createdAt);
 return {driver,vehicles:[...assigned.values()],firstRecordedAt:seen.sort()[0]||null,driverSince:driver.driverSince||null,issues:issues.filter(i=>i.driverId===driver.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))};
}
