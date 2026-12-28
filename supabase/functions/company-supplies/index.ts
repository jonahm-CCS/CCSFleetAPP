import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {applySupplyOperation,SupplyError} from './model.mjs';
const db=createClient(Deno.env.get('SUPABASE_URL')!,JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://ccs-fleetapp.com','https://www.ccs-fleetapp.com','https://jonahm-ccs.github.io']);
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers={'Access-Control-Allow-Origin':origins.has(origin)?origin:'https://ccs-fleetapp.com','Vary':'Origin','Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Use POST.'},405);
 if(origin&&!origins.has(origin))return reply({error:'Origin not permitted.'},403);
 try{
  if(!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Use application/json.'},415);
  const reader=req.body?.getReader();
  if(!reader)return reply({error:'Request required.'},400);
  const decoder=new TextDecoder();let raw='',size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536){await reader.cancel();return reply({error:'Request too large.'},413)}raw+=decoder.decode(value,{stream:true})}
  raw+=decoder.decode();
  let body;try{body=JSON.parse(raw)}catch{return reply({error:'Invalid request.'},400)}
  if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'Invalid request.'},400);
  const {proof,operation,revision}=body;
  if(typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof))return reply({error:'Check your company password.'},403);
  const bytes=Uint8Array.from(proof.match(/../g)!,x=>parseInt(x,16));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  // Reuse the existing company-access verifier; never expose device records or the service key.
  const {data:allowed,error:authError}=await db.from('company_devices').select('id').eq('id',1).eq('access_hash',hash).maybeSingle();
  if(authError)throw authError;
  if(!allowed)return reply({error:'Check your company password.'},403);
  const {data:row,error}=await db.from('company_supplies_state').select('revision,payload').eq('id',1).single();
  if(error)throw error;
  if(operation===undefined)return reply(row);
  if(typeof revision!=='number'||!Number.isSafeInteger(revision))return reply({error:'Refresh supplies before saving.'},400);
  // A repeated acknowledged or network-retried request does not change stock twice.
  if(row.payload.operations?.includes(operation?.requestId))return reply(row);
  if(revision!==row.revision)return reply({error:'Inventory changed elsewhere. Refresh the current stock and retry.'},409);
  const next=applySupplyOperation(row.payload,operation);
  const {data:saved,error:saveError}=await db.from('company_supplies_state').update({payload:next,revision:row.revision+1,updated_at:new Date().toISOString()}).eq('id',1).eq('revision',revision).select('revision,payload').maybeSingle();
  if(saveError)throw saveError;
  if(!saved)return reply({error:'Inventory changed elsewhere. Refresh the current stock and retry.'},409);
  return reply(saved);
 }catch(e){
  if(e instanceof SupplyError)return reply({error:e.message},e.status);
  console.error('Company supplies request failed',e?.code||e?.name||'unknown');
  return reply({error:'Supplies could not be saved or loaded. Retry shortly.'},503);
 }
});
