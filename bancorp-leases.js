export function bancorpLeaseRecords(vehicle,evidence=[],uploads=[]){
 const accepted=new Map(uploads.filter(u=>u.sourceId==='bancorp'&&u.status==='Accepted').map(u=>[u.id,u]));
 const latest=[...accepted.values()].sort((a,b)=>String(b.uploadedAt).localeCompare(String(a.uploadedAt)))[0];
 const rows=evidence.filter(e=>e.vehicleId===vehicle.id&&e.sourceId==='bancorp'&&e.active!==false&&!e.needsReview&&e.fields?.vin===vehicle.vin&&accepted.has(e.uploadId)&&e.raw?.['Contract number']&&Array.isArray(e.raw?.Charges)).sort((a,b)=>String(accepted.get(b.uploadId).uploadedAt).localeCompare(String(accepted.get(a.uploadId).uploadedAt)));
 return rows.filter(e=>e.uploadId===rows[0]?.uploadId).map(e=>({e,upload:accepted.get(e.uploadId),historical:e.uploadId!==latest?.id}));
}
