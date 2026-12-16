import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
const db=createClient(Deno.env.get('SUPABASE_URL')!,JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const headers={'Access-Control-Allow-Origin':'https://ccs-fleetapp.com','Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
const channel='C0ALPT6QAJF';
const clean=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]+/g,' ').trim().replace(/\s+/g,' ').slice(0,150):'';
export function deviceMessage(info,id,status,version){
 if(!info)return null;
 const user=clean(info.user),previous=clean(info.previous);
 if(version!==0&&(!user||user.toLowerCase()===previous.toLowerCase()))return null;
 const title=version===0?'New company device':'Device assigned to a new user';
 const fields=[
  ['Device',clean(info.type)||'Unknown'],['Device ID',clean(info.code)||'Record #'+id],
  ...(version===0?[]:[['Previous user',previous||'Unassigned']]),
  [version===0?'Assigned to':'New user',user||'Unassigned'],
  ['Status',status],['Phone',clean(info.phone)],['Division',clean(info.division)],
  ['Location',clean(info.location)],['Date assigned',clean(info.date)]
 ].filter(([,value])=>value);
 const url='https://ccs-fleetapp.com/#devices';
 return {channel,text:[title,...fields.map(pair=>pair.join(': ')),url].join('\n').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  blocks:[{type:'header',text:{type:'plain_text',text:title}},
   {type:'section',fields:fields.map(([label,value])=>({type:'plain_text',text:label+'\n'+value,emoji:false}))},
   {type:'section',text:{type:'mrkdwn',text:'<'+url+'|Open Company devices>'}}],
  mrkdwn:false,parse:'none',unfurl_links:false,unfurl_media:false};
}
export async function sendDevice(info,id,status,version,token,send=fetch){
 try{
  const message=deviceMessage(info,id,status,version);
  if(!message)return null;
  if(!token)return 'failed';
  const response=await send('https://slack.com/api/chat.postMessage',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(message),signal:AbortSignal.timeout(8000)});
  return (await response.json()).ok?'sent':'failed';
 }catch{return 'unconfirmed'}
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return reply({},405);
 try{
  const {proof,id,status,version,encrypted,notice}=await req.json();
  if(typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof))return reply({},403);
  const bytes=Uint8Array.from(proof.match(/../g)!,x=>parseInt(x,16));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  if(id===undefined){
   const {data,error}=await db.from('company_devices').select('id,status,version,encrypted').eq('access_hash',hash).order('id');
   if(error)return reply({},500);
   return data.length?reply(data):reply({},403);
  }
  if(!Number.isInteger(id)||!Number.isInteger(version)||!['Active','Inactive','Unknown'].includes(status))return reply({},400);
  if(encrypted!==undefined){
   if(typeof encrypted!=="string"||encrypted.length>65536)return reply({},400);
   const {data,error}=await db.rpc("save_company_device",{p_hash:hash,p_id:id,p_version:version,p_status:status,p_payload:encrypted});
   if(error)return reply({},500);
   if(!data)return reply({},409);
   const delivery=await sendDevice(notice,id,status,version,Deno.env.get('FLEET_SLACK_BOT_TOKEN'));
   return reply({...data,delivery});
  }
  const {data,error}=await db.from('company_devices').update({status,version:version+1}).eq('access_hash',hash).eq('id',id).eq('version',version).select('id,version,status').maybeSingle();
  if(error)return reply({},500);
  return data?reply(data):reply({},409);
 }catch{return reply({},400)}
});
