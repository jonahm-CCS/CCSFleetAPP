import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
const db=createClient(Deno.env.get('SUPABASE_URL')!,JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://ccs-fleetapp.com','https://www.ccs-fleetapp.com','https://jonahm-ccs.github.io']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const metadata='id,created_at';
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'',headers={'Access-Control-Allow-Origin':origins.has(origin)?origin:'https://ccs-fleetapp.com','Vary':'Origin','Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Use POST.'},405);
 if(origin&&!origins.has(origin))return reply({error:'Origin not permitted.'},403);
 try{
  if(!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Use application/json.'},415);
  const reader=req.body?.getReader();if(!reader)return reply({error:'Request required.'},400);
  const decoder=new TextDecoder();let raw='',size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1120000){await reader.cancel();return reply({error:'Photo request too large.'},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
  let b;try{b=JSON.parse(raw)}catch{return reply({error:'Invalid request.'},400)}
  if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.proof!=='string'||!/^[a-f0-9]{64}$/.test(b.proof))return reply({error:'Unlock the company workspace.'},403);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(b.proof.match(/../g),x=>parseInt(x,16)))),x=>x.toString(16).padStart(2,'0')).join('');
  const {data:allowed,error:authError}=await db.from('company_devices').select('id').eq('id',1).eq('access_hash',hash).maybeSingle();
  if(authError)throw authError;if(!allowed)return reply({error:'Unlock the company workspace.'},403);
  const {kind,ownerId,action,id,ciphertext}=b;
  if(!['device','supply','vehicle','inspection'].includes(kind)||typeof ownerId!=='string'||!/^[a-z0-9-]{1,80}$/i.test(ownerId)||!['list','get','add','delete'].includes(action))return reply({error:'Invalid photo request.'},400);
  // Verify an actual inventory record before permitting access to its photos.
  if(kind==='device'){
   if(!/^\d{1,10}$/.test(ownerId)||Number(ownerId)>2147483647)return reply({error:'Invalid device.'},400);
   const {data,error}=await db.from('company_devices').select('id').eq('id',Number(ownerId)).eq('access_hash',hash).maybeSingle();if(error)throw error;if(!data)return reply({error:'Device not found.'},404);
  }else if(kind==='supply'){
   const {data,error}=await db.from('company_supplies_state').select('payload').eq('id',1).single();if(error)throw error;
   if(!data.payload.items?.some((item:any)=>item.id===ownerId))return reply({error:'Supply not found.'},404);
  }else{
   // Check the real fleet owner without loading the entire shared payload.
   const collection=kind==='vehicle'?'vehicles':'inspections';
   const {data,error}=await db.from('fleet_state').select('id').eq('id',1).contains('payload',{records:{[collection]:[{id:ownerId}]}}).maybeSingle();
   if(error)throw error;if(!data)return reply({error:kind==='vehicle'?'Vehicle not found.':'Inspection not found.'},404);
  }
  const scoped=()=>db.from('asset_photos').select(metadata).eq('kind',kind).eq('owner_id',ownerId);
  if(action==='list'){const {data,error}=await scoped().order('created_at',{ascending:false});if(error)throw error;return reply({photos:data});}
  if(typeof id!=='string'||!uuid.test(id))return reply({error:'Invalid photo ID.'},400);
  if(action==='get'){const {data,error}=await db.from('asset_photos').select('id,created_at,ciphertext').eq('kind',kind).eq('owner_id',ownerId).eq('id',id).maybeSingle();if(error)throw error;return data?reply(data):reply({error:'Photo not found.'},404);}
  if(action==='delete'){const {error}=await db.from('asset_photos').delete().eq('kind',kind).eq('owner_id',ownerId).eq('id',id);if(error)throw error;return reply({ok:true});}
  if(typeof ciphertext!=='string'||ciphertext.length<40||ciphertext.length>1100000||!/^v1\.[A-Za-z0-9+/]+={0,2}$/.test(ciphertext))return reply({error:'Invalid encrypted photograph.'},400);
  const {data:current,error:readError}=await db.from('asset_photos').select('id,slot,created_at').eq('kind',kind).eq('owner_id',ownerId);if(readError)throw readError;
  const existing=current.find(p=>p.id===id);if(existing)return reply({id:existing.id,created_at:existing.created_at});
  const slot=Array.from({length:12},(_,i)=>i+1).find(n=>!current.some(p=>p.slot===n));
  if(!slot)return reply({error:'This record already has 12 photos. Remove one before adding another.'},409);
  const {data:saved,error:saveError}=await db.from('asset_photos').insert({id,kind,owner_id:ownerId,slot,ciphertext}).select(metadata).single();
  if(saveError?.code==='23505')return reply({error:'Photos changed elsewhere. Retry the same photo.'},409);
  if(saveError)throw saveError;return reply(saved,201);
 }catch(e){console.error('Asset photo request failed',e?.code||e?.name||'unknown');return reply({error:'Photos could not be loaded or saved. Please retry.'},503);}
});
