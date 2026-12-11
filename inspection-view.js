const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
export function inspectionContext(v,drivers){
 const current=drivers.filter(d=>!d.archived&&!d.mergedInto),assigned=current.find(d=>d.id===v.driverId)||(!v.driverId&&v.driver?current.find(d=>d.name.trim().toLowerCase()===v.driver.trim().toLowerCase()):null);
 const reported=current.filter(d=>!d.isServiceDriver&&(d.reportedVin&&key(d.reportedVin)===key(v.vin)||d.reportedPlate&&key(d.reportedPlate)===key(v.plate)));
 return {driver:v.section==='Services'||v.isServiceVehicle?'Services pool':assigned?.name||v.driver||'Not assigned',reported:reported.filter(d=>d.id!==assigned?.id).map(d=>d.name),region:v.region||'Not recorded',market:v.location||assigned?.market||'Not recorded',marketSource:v.location?'Vehicle location':assigned?.market?'Assigned driver market':''};
}
