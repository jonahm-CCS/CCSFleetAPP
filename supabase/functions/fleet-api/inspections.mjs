import {eligibleForInspection} from './inspection-reminders.mjs';
import {createHash} from 'node:crypto';
export function importInspections({all,put,audit,rows,filename}){
 if(!Array.isArray(rows)||!rows.length||rows.length>500||typeof filename!=='string'||!filename.trim())throw Error('Inspection rows and source filename are required (maximum 500).');
 const result={added:0,existing:0,unmatched:[]};
 for(const [i,row] of rows.entries()){
  const vin=String(row.vin||'').trim().toUpperCase(),matches=all('vehicles').filter(v=>!v.mergedInto&&v.vin===vin);
  if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)||matches.length!==1){result.unmatched.push({row:i+1,vin,reason:'No unique full VIN match'});continue;}
  if(!eligibleForInspection(matches[0])){result.exempt=(result.exempt||0)+1;continue;}
  if(all('inspections').some(x=>x.vehicleId===matches[0].id&&x.status==='Needed')){result.existing++;continue;}
  const id='inspection-'+createHash('sha256').update(vin+'|'+String(row.sourceExpiration||'')).digest('hex').slice(0,24);
  if(all('inspections').some(x=>x.id===id)){result.existing++;continue;}
  const fields=Object.fromEntries(['plate','sourceState','sourceExpiration','asset','sourceSequence','sourceAddress','sourceRow'].map(k=>[k,String(row[k]||'').slice(0,500)]));
  put('inspections',{id,vehicleId:matches[0].id,vin,...fields,sourceFilename:filename.slice(0,180),status:'Needed',version:1,createdAt:new Date().toISOString()});
  audit('Inspection required',matches[0],filename+': inspection required; source row '+fields.sourceRow+'.');result.added++;
 }
 return result;
}
