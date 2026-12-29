// Photos use a separate, domain-separated browser encryption key and are loaded
// per record. No plaintext image or key is sent to the server.
const encoder=new TextEncoder();
export const PHOTO_LIMIT=12;
const MAX_BYTES=780000;
const base64=bytes=>{let text='';for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(text)};
const unbase64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export async function derivePhotoKey(material){
 const root=await crypto.subtle.importKey('raw',material,'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('ccs-asset-photos-v1'),info:encoder.encode('asset-photo-content')},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
const context=(kind,ownerId,id)=>encoder.encode('ccs-photo-v1:'+kind+':'+ownerId+':'+id);
export async function encryptPhoto(key,kind,ownerId,id,bytes){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MAX_BYTES)throw Error('Photo exceeds the size limit.');
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(kind,ownerId,id)},key,bytes));
 const joined=new Uint8Array(iv.length+cipher.length);joined.set(iv);joined.set(cipher,iv.length);
 return 'v1.'+base64(joined);
}
export async function decryptPhoto(key,kind,ownerId,id,value){
 if(typeof value!=='string'||!value.startsWith('v1.'))throw Error('Invalid photo format.');
 const bytes=unbase64(value.slice(3));
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:context(kind,ownerId,id)},key,bytes.slice(12)));
}
export function photoClient(session,endpoint,kind,ownerId){
 ownerId=String(ownerId);
 async function request(action,extra={}){
  let response;try{response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({proof:session.proof,kind,ownerId,action,...extra})})}catch{throw Error('Photo connection lost. Please retry.')}
  let result;try{result=await response.json()}catch{throw Error('Photo response could not be confirmed. Please retry.')}
  if(!response.ok)throw Error(result.error||'Photo request failed.');
  return result;
 }
 return {list:async()=> (await request('list')).photos,
  async get(id){const p=await request('get',{id});return {...p,bytes:await decryptPhoto(session.photoKey,kind,ownerId,id,p.ciphertext)}},
  async add(photo){return request('add',{id:photo.id,ciphertext:await encryptPhoto(session.photoKey,kind,ownerId,photo.id,photo.bytes)})},
  remove:id=>request('delete',{id})};
}
export async function preparePhoto(file){
 if(!file||file.size>25*1024*1024)throw Error('Choose a photo no larger than 25 MB.');
 let bitmap;
 try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{throw Error('This image format could not be opened. Try a JPG, PNG or a camera photo.')}
 try{
  if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>100000000)throw Error('Image dimensions are too large.');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  let size=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),quality=.83;
  for(let attempt=0;attempt<8;attempt++){
   canvas.width=Math.max(1,Math.round(bitmap.width*size));canvas.height=Math.max(1,Math.round(bitmap.height*size));
   ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
   if(blob&&blob.size<=MAX_BYTES)return {id:crypto.randomUUID(),bytes:new Uint8Array(await blob.arrayBuffer())};
   quality=Math.max(.48,quality-.07);size*=.84;
  }
  throw Error('Photo could not be compressed to the supported size.');
 }finally{bitmap.close()}
}
export const photoPickerMarkup=(staged=false)=>`<section class="asset-photo-box" data-asset-photo-picker><div class="asset-photo-head"><h3>Photos</h3><div class="actions"><button type="button" data-photo-camera>Take photo</button><button type="button" data-photo-upload>Upload photos</button></div></div><input type="file" accept="image/*" capture="environment" data-photo-camera-input hidden><input type="file" accept="image/*" multiple data-photo-upload-input hidden><p class="muted">Up to 12 photos per record. ${staged?'Photos are saved after the item is saved.':'Photos are saved only when you select Save photos.'}</p><div data-photo-status role="status" aria-live="polite"></div><div class="asset-photo-grid" data-photo-grid></div>${staged?'':'<button type="button" class="primary" data-photo-save hidden>Save photos</button>'}</section>`;
function renderTile(photo,kind,remove){
 const tile=document.createElement('div');tile.className='asset-photo-tile';
 const img=document.createElement('img');img.alt=kind==='pending'?'Photo to save':'Saved asset photo';img.loading='lazy';img.src='data:image/jpeg;base64,'+base64(photo.bytes);
 img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label','Enlarge photo');const zoom=()=>{tile.classList.toggle('asset-photo-enlarged');img.setAttribute('aria-label',tile.classList.contains('asset-photo-enlarged')?'Reduce photo':'Enlarge photo')};img.onclick=zoom;img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();zoom()}};
 const label=document.createElement('small');label.textContent=kind==='pending'?'Not yet saved':new Date(photo.created_at).toLocaleDateString();
 const del=document.createElement('button');del.type='button';del.className='compact';del.textContent=kind==='pending'?'Remove':'Delete photo';del.onclick=remove;
 tile.append(img,label,del);return tile;
}
export async function savePhotoQueue(client,photos,isCurrent=()=>true){
 const failed=[];let saved=0;
 for(const photo of photos){if(!isCurrent()){failed.push(photo);continue}try{await client.add(photo);saved++}catch{failed.push(photo)}}
 return {saved,failed};
}
// session and DOM guards prevent late work from rendering after workspace lock.
export function mountPhotoPicker(root,{client=null,initial=[],isCurrent=()=>true}={}){
 if(!root)return {pending:()=>[],busy:()=>false};
 let pending=[...initial],saved=[],busy=false;
 const grid=root.querySelector('[data-photo-grid]'),status=root.querySelector('[data-photo-status]'),saveButton=root.querySelector('[data-photo-save]');
 const active=()=>root.isConnected&&isCurrent();
 const setStatus=text=>{if(active())status.textContent=text};
 function draw(){
  if(!active())return;grid.replaceChildren();
  for(const p of saved)grid.append(renderTile(p,'saved',async()=>{if(busy||!active()||!confirm('Delete this saved photo?'))return;busy=true;try{await client.remove(p.id);if(active()){saved=saved.filter(x=>x.id!==p.id);draw();setStatus('Photo deleted.')}}catch(e){setStatus(e.message)}finally{busy=false;draw()}}));
  for(const p of pending)grid.append(renderTile(p,'pending',()=>{if(busy)return;pending=pending.filter(x=>x!==p);draw()}));
  if(saveButton){saveButton.hidden=!pending.length;saveButton.disabled=busy;}
  for(const b of root.querySelectorAll('[data-photo-camera],[data-photo-upload]'))b.disabled=busy||saved.length+pending.length>=PHOTO_LIMIT;
 }
 async function load(){
  if(!client||!active())return;
  busy=true;draw();setStatus('Loading saved photos…');
  try{const list=await client.list();if(!active())return;const loaded=[];let failures=0;for(const item of list){if(!active())return;try{loaded.push(await client.get(item.id))}catch{failures++}}if(!active())return;saved=loaded;setStatus(failures?'Some photos could not be loaded. Reopen to retry.':saved.length?'':'No saved photos yet.');}
  catch(e){setStatus(e.message)}finally{busy=false;draw()}
 }
 async function select(input){
  if(!active()||busy)return;const files=[...input.files];input.value='';if(!files.length)return;
  busy=true;draw();setStatus('Preparing photos…');
  let error='';for(const file of files){if(!active())return;if(saved.length+pending.length>=PHOTO_LIMIT){error='12-photo limit reached.';break}try{pending.push(await preparePhoto(file))}catch(e){error=e.message}}
  busy=false;draw();setStatus(error||`${pending.length} photo${pending.length===1?'':'s'} ready to save.`);
 }
 root.querySelector('[data-photo-camera]').onclick=()=>root.querySelector('[data-photo-camera-input]').click();
 root.querySelector('[data-photo-upload]').onclick=()=>root.querySelector('[data-photo-upload-input]').click();
 for(const input of root.querySelectorAll('input[type=file]'))input.onchange=()=>select(input);
 if(saveButton)saveButton.onclick=async()=>{if(!active()||busy||!pending.length)return;busy=true;draw();setStatus('Saving photos…');const result=await savePhotoQueue(client,pending,active);if(!active())return;pending=result.failed;await load();setStatus(result.failed.length?`${result.saved} saved; ${result.failed.length} not saved. Select Save photos to retry.`:`${result.saved} photo${result.saved===1?'':'s'} saved.`);};
 draw();if(client)load();
 return {pending:()=>[...pending],busy:()=>busy};
}
