// Use creation time, not the latest edit, registration date or model year.
export function recentVehicles(vehicles,days=30,now=Date.now()){
 const end=typeof now==='number'?now:new Date(now).getTime();
 const cutoff=days==='all'?-Infinity:end-Number(days)*86400000;
 return vehicles.filter(v=>!v.mergedInto&&v.operationalState!=='Disposed').map(v=>({vehicle:v,addedAt:Date.parse(v.createdAt||'')}))
  .filter(v=>Number.isFinite(v.addedAt)&&v.addedAt>=cutoff&&v.addedAt<=end)
  .sort((a,b)=>b.addedAt-a.addedAt||String(b.vehicle.unitNumber||'').localeCompare(String(a.vehicle.unitNumber||''),undefined,{numeric:true})||String(a.vehicle.id).localeCompare(String(b.vehicle.id)))
  .map(v=>v.vehicle);
}
export const recentVehicleCsvHeaders=['Date added','CCS number','Year','Make','Model','Asset type','VIN','License plate','Plate state','Section','Ownership'];
export function recentVehicleCsvRows(rows,ownershipOf=v=>v.ownership||'',assetTypeOf=v=>v.assetType||'Vehicle'){
 return rows.map(v=>{
  const date=new Date(v.createdAt);
  const dateAdded=Number.isFinite(date.getTime())?[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-'):'';
  return {'Date added':dateAdded,'CCS number':v.unitNumber?'CCS '+v.unitNumber:'','Year':v.year??'','Make':v.make||'','Model':v.model||'','Asset type':assetTypeOf(v),'VIN':v.vin||'','License plate':v.plate||'','Plate state':v.plateState||'','Section':v.section||'','Ownership':ownershipOf(v)};
 });
}
