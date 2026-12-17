// The server owns accepted archive jobs. This small outbox only covers a lost
// acknowledgement or a temporary connection failure before a job is accepted.
const key='ccs-fleet-archive-outbox-v1';
const retryable=e=>!Number.isInteger(e.status)||e.status===0||e.status===408||e.status===429||e.status>=500;
export class ArchiveQueue {
 constructor({api,storage,notify=()=>{},completed=()=>{},now=()=>Date.now(),uuid=()=>crypto.randomUUID()}){
  Object.assign(this,{api,storage,notify,completed,now,uuid});
  this.jobs=new Map();this.localErrors=new Map();this.busy=false;
  try{this.outbox=JSON.parse(storage?.getItem(key)||'[]');if(!Array.isArray(this.outbox))this.outbox=[];}catch{this.outbox=[];}
 }
 persist(){try{this.storage?.setItem(key,JSON.stringify(this.outbox));}catch{/* Retry remains in memory if storage is unavailable. */}}
 entries(){
  const rows=[...this.jobs.values(),...this.localErrors.values(),...this.outbox.map(x=>({id:x.requestId,driver_id:x.driverId,expected_version:x.version,status:'submitting',attempts:x.attempts,detail:x.attempts?'Connection interrupted — retrying submission. Keep this tab open until accepted.':'Submitting to archive queue…',created_at:new Date(x.created).toISOString(),updated_at:new Date(x.created).toISOString()}))];
  return rows.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 }
 pendingFor(id){return this.entries().find(j=>j.driver_id===id&&['queued','submitting'].includes(j.status));}
 enqueue(driverId,version,note){
  if(this.pendingFor(driverId))return false;
  if(!Number.isInteger(version)||typeof note!=='string'||note.trim().length<3||note.length>5000)throw Error('Enter a valid archive reason (3–5,000 characters).');
  this.outbox.push({requestId:this.uuid(),driverId,version,note:note.trim(),created:this.now(),attempts:0,due:0});this.persist();this.notify();return true;
 }
 remember(job,submitted=false){
  const prior=this.jobs.get(job.id);
  this.jobs.set(job.id,job);
  if(job.status==='completed'&&(submitted||prior?.status==='queued'))this.completed(job);
 }
 async tick(){
  if(this.busy)return;
  this.busy=true;
  try{
   for(const item of [...this.outbox]){
    if(item.due>this.now())continue;
    try{
     const job=await this.api('/api/driver-archive-jobs','POST',{requestId:item.requestId,driverId:item.driverId,version:item.version,note:item.note});
     this.remember(job,true);this.outbox=this.outbox.filter(x=>x.requestId!==item.requestId);
    }catch(e){
     if(retryable(e)){item.attempts++;item.due=this.now()+Math.min(120000,5000*2**Math.min(item.attempts-1,5));}
     else{this.localErrors.set(item.requestId,{id:item.requestId,driver_id:item.driverId,status:'failed',detail:e.message,created_at:new Date(item.created).toISOString(),updated_at:new Date(this.now()).toISOString()});this.outbox=this.outbox.filter(x=>x.requestId!==item.requestId);}
    }
    this.persist();this.notify();
   }
   try{
    const jobs=await this.api('/api/driver-archive-jobs');if(Array.isArray(jobs))for(const job of jobs)this.remember(job);
    // The status table only exposes the last 24h, except pending jobs.
    for(const [id,job] of this.jobs)if(job.status!=='queued'&&Date.parse(job.updated_at)<this.now()-86400000)this.jobs.delete(id);
   }catch{/* Retain the last known status; the next poll resumes automatically. */}
  }finally{this.busy=false;this.notify();}
 }
 async cancel(id){
  const job=await this.api('/api/driver-archive-jobs/'+encodeURIComponent(id)+'/cancel','POST',{});
  this.remember(job);this.notify();return job;
 }
}
