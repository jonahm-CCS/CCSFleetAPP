// The active Asset Management register is the vehicle roster used for insurance.
// This status is an administrative reconciliation result, not evidence of
// individual policy coverage, a policy endorsement, or a completed physical check.
export const VEHICLE_INSURANCE_BASIS='Asset Management vehicle register';
export const RETIRED_INSURANCE_SOURCE='emc';
export const RETIREMENT_REASON='Vehicle insurance roster is maintained from the Asset Management register; the historical EMC upload is no longer a required comparison.';
export const vehicleInsuranceSatisfied=v=>!!v&&!v.mergedInto&&v.operationalState!=='Disposed';
export function vehicleInsuranceFields(v){
 return {vehicleInsuranceStatus:vehicleInsuranceSatisfied(v)?'Satisfied':'Not applicable',vehicleInsuranceBasis:VEHICLE_INSURANCE_BASIS};
}
export const isRetiredInsuranceSource=id=>id===RETIRED_INSURANCE_SOURCE;
export function isRetiredInsuranceIssue(issue,uploads=[]){
 if(issue.field==='insurance'&&issue.message==='Not listed by exact VIN in supplied EMC list')return true;
 const source=issue.sourceId||uploads.find(u=>u.id===issue.uploadId)?.sourceId;
 return isRetiredInsuranceSource(source)&&['insurance','sourcePresence'].includes(issue.field);
}
export function applyVehicleInsurancePolicy({all,put,audit,uploads=all('uploads')},at=new Date().toISOString()){
 const source=all('sources').find(s=>isRetiredInsuranceSource(s.id));
 let retired=false,closed=0;
 if(source&&source.status!=='Retired'){
  put('sources',{...source,status:'Retired',retiredAt:source.retiredAt||at,retirementReason:RETIREMENT_REASON});
  retired=true;
 }
 for(const i of all('issues')){
  if(i.status!=='Open'||!isRetiredInsuranceIssue(i,uploads))continue;
  put('issues',{...i,status:'Resolved',acknowledged:true,resolution:RETIREMENT_REASON,resolvedAt:at,vehicleInsurancePolicy:true});closed++;
 }
 if(retired||closed)audit('Vehicle insurance roster policy',null,`${RETIREMENT_REASON} ${closed} obsolete review item(s) resolved; prior uploads, insurance documents and physical checks retained.`);
 return {retired,closed};
}
