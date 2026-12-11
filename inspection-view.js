export {inspectionContext} from './supabase/functions/fleet-api/inspection-context.mjs';
export function completedWithinDays(inspection,days,at=new Date()){
 if(inspection.status!=='Completed')return false;if(!days)return true;
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at),get=k=>parts.find(p=>p.type===k).value;
 const today=Date.parse(`${get('year')}-${get('month')}-${get('day')}T00:00:00Z`),date=Date.parse(String(inspection.completedDate||'')+'T00:00:00Z');
 const age=(today-date)/86400000;return Number.isFinite(age)&&age>=0&&age<Number(days);
}
