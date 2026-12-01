// Keep financial snapshots attached to their matched source evidence, not editable master identity.
export function leaseDate(value){
 const s=String(value??'').trim();if(!s)return '';
 if(/^\d+(\.\d+)?$/.test(s)&&+s>20000&&+s<100000)return new Date(Date.UTC(1899,11,30)+Number(s)*86400000).toISOString().slice(0,10);
 const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);return m?`${m[3]}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`:s;
}
export function moventumLeaseRecords(vehicle,evidence=[],uploads=[]){
 const uploadMap=new Map(uploads.map(u=>[u.id,u]));
 const accepted=uploads.filter(u=>u.sourceId==='moventum'&&u.status==='Accepted').sort((a,b)=>String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
 const candidates=evidence.filter(e=>e.vehicleId===vehicle.id&&e.sourceId==='moventum'&&e.active!==false&&uploadMap.get(e.uploadId)?.status==='Accepted'&&String(e.raw?.['Lease Id']||'').trim()&&!e.needsReview&&e.fields?.vin===vehicle.vin).sort((a,b)=>String(uploadMap.get(b.uploadId)?.uploadedAt).localeCompare(String(uploadMap.get(a.uploadId)?.uploadedAt)));
 // One latest financial report per vehicle; do not mix fields from different snapshots.
 const latest=candidates[0];if(!latest)return [];
 return candidates.filter(e=>e.uploadId===latest.uploadId).map(e=>{
  const r=e.raw,date=k=>leaseDate(r[k]),money=k=>r[k]==null||String(r[k]).trim()===''?'':Number.isFinite(Number(String(r[k]).replace(/[$,]/g,'')))?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(String(r[k]).replace(/[$,]/g,''))):String(r[k]);
  return {e,upload:uploadMap.get(e.uploadId),historical:accepted[0]?.id!==e.uploadId,values:{'Lease ID':r['Lease Id']||'','Lease type':r['Lease Type']||'','Vehicle status':r['Vehicle Status']||'','Start date':date('Start Date'),'Expiration date':date('Expiration Date'),'Lease length (months)':r['Lease Length']??'','Months in service (reported)':r['Months In Service']??'','Capitalized cost':money('Cap Cost'),'Net book value':money('Net Book Value'),'Residual at term':money('Residual at Term'),'Customer ID':r['Customer Id']||'','Customer name':r['Customer Name']||''}};
 });
}
