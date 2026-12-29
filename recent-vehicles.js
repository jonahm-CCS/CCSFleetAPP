// Use creation time, not the latest edit, registration date or model year.
export function recentVehicles(vehicles,days=30,now=Date.now()){
 const end=typeof now==='number'?now:new Date(now).getTime();
 const cutoff=days==='all'?-Infinity:end-Number(days)*86400000;
 return vehicles.filter(v=>!v.mergedInto&&v.operationalState!=='Disposed').map(v=>({vehicle:v,addedAt:Date.parse(v.createdAt||'')}))
  .filter(v=>Number.isFinite(v.addedAt)&&v.addedAt>=cutoff&&v.addedAt<=end)
  .sort((a,b)=>b.addedAt-a.addedAt||String(b.vehicle.unitNumber||'').localeCompare(String(a.vehicle.unitNumber||''),undefined,{numeric:true})||String(a.vehicle.id).localeCompare(String(b.vehicle.id)))
  .map(v=>v.vehicle);
}
