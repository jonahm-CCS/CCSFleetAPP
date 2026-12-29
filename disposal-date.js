// Existing disposal actions append a dated lifecycle note. Do not substitute
// registration, import, creation, or last-edited dates for disposal dates.
function validDate(value){
 const s=String(value??'').slice(0,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';
 const t=Date.parse(s+'T00:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?s:'';
}
export function disposalDate(vehicle,audit=[]){
 if(vehicle.operationalState!=='Disposed')return '';
 const entries=[...String(vehicle.notes??'').replace(/\\n/g,'\n').matchAll(/^[ \t]*(Disposed|Restored) (\d{4}-\d{2}-\d{2}):/gm)];
 const last=entries.at(-1);
 if(last?.[1]==='Disposed'&&validDate(last[2]))return last[2];
 // Only an actual status transition is evidence; ordinary audit entries
 // often have no before snapshot and are not disposal actions.
 const transition=audit.filter(a=>a.vehicleId===vehicle.id&&a.before?.operationalState&&a.before.operationalState!=='Disposed'&&a.after?.operationalState==='Disposed'&&validDate(a.time)).sort((a,b)=>String(b.time).localeCompare(String(a.time)))[0];
 const recorded=validDate(transition?.time);
 return last?.[1]==='Restored'&&recorded<last[2]?'':recorded;
}
