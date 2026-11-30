// Shared insurance cards are resolved from current plate state, never copied to drivers.
const stateNames={COLORADO:'CO',GEORGIA:'GA','NORTH CAROLINA':'NC',TEXAS:'TX','SOUTH CAROLINA':'SC',FLORIDA:'FL'};
export function normalizePlateState(value){const s=String(value||'').trim().toUpperCase();return stateNames[s]||s;}
export function stateInsuranceCards(vehicle,documents=[]){
 if(!vehicle||vehicle.mergedInto)return [];
 const state=normalizePlateState(vehicle.plateState);
 if(!state)return [];
 return documents.filter(d=>d.scope==='plate-state-insurance'&&d.active!==false&&normalizePlateState(d.plateState)===state);
}
export function vehicleDocuments(vehicle,documents=[]){
 if(!vehicle)return [];
 return [...documents.filter(d=>d.vehicleId===vehicle.id&&d.active!==false),...stateInsuranceCards(vehicle,documents)];
}
export function driverVehicles(driver,vehicles=[]){
 if(!driver||driver.archived||driver.voidedByUpload)return [];
 return vehicles.filter(v=>v.driverId===driver.id&&!v.mergedInto&&v.operationalState!=='Disposed');
}
export function driverInsuranceDocuments(driver,vehicles=[],documents=[]){
 return driverVehicles(driver,vehicles).flatMap(vehicle=>stateInsuranceCards(vehicle,documents).map(document=>({vehicle,document})));
}
