import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
const db=createClient(Deno.env.get('SUPABASE_URL')!,JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const headers={'Access-Control-Allow-Origin':'https://ccs-fleetapp.com','Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return reply({},405);
 try{
  const {proof,id,status,version,encrypted}=await req.json();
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
   return data?reply(data):reply({},409);
  }
  const {data,error}=await db.from('company_devices').update({status,version:version+1}).eq('access_hash',hash).eq('id',id).eq('version',version).select('id,version,status').maybeSingle();
  if(error)return reply({},500);
  return data?reply(data):reply({},409);
 }catch{return reply({},400)}
});
