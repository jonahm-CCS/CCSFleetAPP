import {saveInspectionDelivery} from './inspection-reminders.mjs';
import {notifyDriverIssue,notifySlackText,saveDelivery} from './slack-notifications.mjs';
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {Buffer} from 'node:buffer';
import {handleFleet} from './engine.mjs';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type,x-ccs-token,authorization,apikey','Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS','Cache-Control':'no-store'};
const secrets=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');
const db=createClient(Deno.env.get('SUPABASE_URL')!,secrets.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json'}});
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 try{
  const path=new URL(req.url).pathname.replace(/^.*\/fleet-api/,'');
  if(path==='/api/slack-notifications/status'&&req.method==='GET')return json({configured:!!Deno.env.get('FLEET_SLACK_BOT_TOKEN'),channel:'fleet-management-ops'});
  if(path==='/health')return json({ok:true,storage:'Supabase',version:'1.0.0'});
  if(!['GET','POST','PUT'].includes(req.method))return json({error:'Method not allowed'},405);
  let body;
  if(req.method!=='GET'){
   if(!req.headers.get('content-type')?.startsWith('application/json'))return json({error:'Use application/json'},415);
   const reader=req.body?.getReader();const chunks=[];let length=0;
   if(reader)while(true){const r=await reader.read();if(r.done)break;length+=r.value.length;if(length>43*1024*1024){await reader.cancel();return json({error:'Upload exceeds 42 MB'},413);}chunks.push(r.value);}
   try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{return json({error:'Invalid JSON'},400);}
   if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Object required'},400);
  }
  // Archive jobs are tiny durable writes, independent of the large shared state document.
  const archiveFields='id,driver_id,expected_version,status,attempts,detail,created_at,updated_at,next_attempt_at';
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(path==='/api/driver-archive-jobs'&&req.method==='GET'){
   const recent=new Date(Date.now()-24*60*60*1000).toISOString();
   const {data,error}=await db.from('fleet_archive_jobs').select(archiveFields).or('status.eq.queued,updated_at.gte.'+recent).order('created_at',{ascending:false}).limit(500);
   if(error)throw error;return json(data);
  }
  if(path==='/api/driver-archive-jobs'&&req.method==='POST'){
   if(typeof body.requestId!=='string'||!uuid.test(body.requestId)||typeof body.driverId!=='string'||!uuid.test(body.driverId)||!Number.isInteger(body.version)||body.version<0||body.version>2147483647||typeof body.note!=='string'||body.note.trim().length<3||body.note.length>5000)return json({error:'Choose a driver and enter a valid archive reason.'},400);
   const insert={id:body.requestId,driver_id:body.driverId,expected_version:body.version,note:body.note.trim()};
   const {data,error}=await db.from('fleet_archive_jobs').insert(insert).select(archiveFields).single();
   if(!error)return json(data,202);
   if(error.code!=='23505')throw error;
   // A lost acknowledgement or duplicate click returns the original job.
   const {data:prior,error:findError}=await db.from('fleet_archive_jobs').select(archiveFields).eq('id',insert.id).maybeSingle();
   if(findError)throw findError;
   if(prior){if(prior.driver_id!==insert.driver_id||prior.expected_version!==insert.expected_version)return json({error:'Archive request ID already used.'},409);return json(prior,prior.status==='queued'?202:200);}
   const {data:pending,error:pendingError}=await db.from('fleet_archive_jobs').select(archiveFields).eq('driver_id',insert.driver_id).eq('expected_version',insert.expected_version).eq('status','queued').maybeSingle();
   if(pendingError)throw pendingError;if(pending)return json(pending,202);
   return json({error:'Archive queue changed. Please reopen the driver record and retry.'},409);
  }
  const cancelArchive=path.match(/^\/api\/driver-archive-jobs\/([0-9a-f-]+)\/cancel$/i);
  if(cancelArchive&&req.method==='POST'){
   if(!uuid.test(cancelArchive[1]))return json({error:'Invalid archive request.'},400);
   const {data,error}=await db.from('fleet_archive_jobs').update({status:'canceled',detail:'Canceled before archiving.',updated_at:new Date().toISOString()}).eq('id',cancelArchive[1]).eq('status','queued').select(archiveFields).maybeSingle();
   if(error)throw error;return data?json(data):json({error:'The request has already changed. Check archive status.'},409);
  }
  if(path==='/api/inspections/require'&&req.method==='POST'){
   if(typeof body.vehicleId!=='string'||!Number.isInteger(body.version))return json({error:'Refresh the vehicle register and retry.'},400);
   const {data,error}=await db.rpc('fleet_require_inspection',{vehicle_id:body.vehicleId,vehicle_version:body.version});
   if(error){console.error(error.code);return json({error:'Inspection save could not be confirmed. Retry safely.'},503)}
   return json(data,data.error?409:200);
  }
  const {data:row,error}=await db.from('fleet_state').select('revision,payload').eq('id',1).single();
  if(error)throw error;
  const state=row.payload;
  if(path==='/api/source-upload/status'&&req.method==='POST'){
   const result=await handleFleet(state,path,req.method,body);
   return new Response(result.body,{status:result.status,headers:{...result.headers,...cors}});
  }
  const before=JSON.stringify(state);
  // Download only the requested stored file; binary files stay out of fleet state.
  const match=path.match(/^\/api\/(?:source-upload\/([^/]+)\/download|documents\/([^/]+))$/);
  if(match&&req.method==='GET'){
   const record=(state.records[match[1]?'uploads':'documents']||[]).find((x:any)=>x.id===(match[1]||match[2]));
   if(!record)return json({error:'File not found'},404);
   if(!record.storagePath)return json({error:'The original file was not included in the published snapshot. Re-upload it in Source Comparison.'},404);
   const {data:file,error:err}=await db.storage.from('fleet-files').download(record.storagePath);if(err)throw err;
   return new Response(file,{headers:{...cors,'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${record.filename}"`}});
  }
  const previousReminderIds=new Set((state.records.inspectionReminders||[]).map((b:any)=>b.id));
  const previousNotifications=new Map((state.records.driverIssues||[]).map((i:any)=>[i.id,i.notification?.status]));
  const result=await handleFleet(state,path,req.method,body);
  const notifications=(state.records.driverIssues||[]).filter((i:any)=>i.notification?.status==='Sending'&&previousNotifications.get(i.id)!=='Sending');
  for(const kind of ['uploads','documents'])for(const record of state.records[kind]||[]){
   if(record.base64){
    const storagePath=kind+'/'+record.id+'/'+record.filename;
    const {error:err}=await db.storage.from('fleet-files').upload(storagePath,Buffer.from(record.base64,'base64'),{contentType:'application/octet-stream',upsert:false});
    if(err)throw err;record.storagePath=storagePath;delete record.base64;
   }
  }
  if(JSON.stringify(state)!==before){
   const {error:saveError}=await db.rpc('fleet_commit',{expected_revision:row.revision,next_payload:state});
   if(saveError){if(saveError.code==='40001')return json({error:'Another employee saved changes. Refresh, reopen this item, and retry. Your changes were not saved.'},409);throw saveError;}
  }
  for(const issue of notifications){
   const delivery=await notifyDriverIssue(issue,Deno.env.get('FLEET_SLACK_BOT_TOKEN'));
   await saveDelivery(db,issue.id,delivery);
  }
  for(const batch of (state.records.inspectionReminders||[]).filter((b:any)=>!previousReminderIds.has(b.id))){
   for(const message of batch.messages){
    const delivery=await notifySlackText(message.id,message.text,Deno.env.get('FLEET_SLACK_BOT_TOKEN'),fetch,true);
    await saveInspectionDelivery(db,batch.id,message.id,delivery);
    await new Promise(resolve=>setTimeout(resolve,1100));
   }
  }
  return new Response(result.body,{status:result.status,headers:{...result.headers,...cors}});
 }catch(e){console.error(e);return json({error:e.status?e.message:'Shared storage request failed. Retry shortly; if it continues, contact the fleet administrator.'},e.status||500);}
});
