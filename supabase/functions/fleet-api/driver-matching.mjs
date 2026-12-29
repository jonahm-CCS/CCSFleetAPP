import {driverNameMatches} from './insurance-drivers.mjs';
const key=value=>String(value||'').trim().toUpperCase();
export const usableDriver=d=>!d.mergedInto&&!d.voidedByUpload;
export function matchExistingDrivers(drivers,fields,nameMatches=driverNameMatches){
 const pool=drivers.filter(usableDriver);
 // Employee IDs are authoritative; archived people are still existing people.
 const ids=fields.employeeId?pool.filter(d=>key(d.employeeId)===key(fields.employeeId)):[];
 const emails=fields.email?pool.filter(d=>key(d.email)===key(fields.email)):[];
 if(ids.length){const conflicting=emails.filter(d=>!ids.includes(d)&&d.employeeId&&key(d.employeeId)!==key(fields.employeeId));return [...ids,...conflicting];}
 if(emails.length)return emails;
 const names=fields.name?pool.filter(d=>nameMatches(d,fields.name)):[];
 const compatible=names.filter(d=>!fields.employeeId||!d.employeeId||key(d.employeeId)===key(fields.employeeId));
 const active=compatible.filter(d=>!d.archived);
 return active.length===1?active:compatible.length?compatible:names;
}
