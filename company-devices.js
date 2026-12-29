import {derivePhotoKey,photoClient,photoPickerMarkup,mountPhotoPicker,savePhotoQueue} from './asset-photos.js?v=1';
import {buildDeviceWelcomeLetter,deviceWelcomeValues,welcomeLetterFilename} from './device-welcome-letter.js?v=1';
import {valueKeys,valuation,comparable,deviceValueCents,deviceValueSummary,valueMoney,retailerUrl,safePriceUrl,phoneValuationFromImei,phoneMissingImei} from './device-valuation.js?v=3';
const statuses=['Active','Inactive','Unknown'];
const colors={Active:'#63dfa0',Inactive:'#ff9096',Unknown:'#ffd078','Phones missing IMEI':'#ffd078'};
const secret=k=>/\bPW$/i.test(k);
const norm=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
const phone=s=>String(s||'').replace(/\D/g,'');
const filters={
 'All devices':()=>true,
 ...Object.fromEntries(statuses.map(s=>[s,d=>d.status===s])),
 Phones:d=>d.fields['What Type of Tech?']==='Phone',
 'Phones missing IMEI':phoneMissingImei,
 Computers:d=>d.fields['What Type of Tech?']==='Computer',
 'Type missing':d=>!d.fields['What Type of Tech?'],
 'No assigned user':d=>!norm(d.fields['Assigned User']),
 'Unpriced':d=>deviceValueCents(d.fields)===null
};
const deviceColumns=[
 ['device','Device / ID'],
 ['Device Model','Make / model'],
 ['status','Status'],
 ['Assigned User','Assigned user'],
 ['Phone Number','Phone'],
 ['Division','Division'],
 ['City and State','City and state'],
 ['Date Assigned','Assigned'],
 ['Estimated Value (USD)','Est. value']
];
const displayDevice=d=>[d.fields['What Type of Tech?']||'Device',d.fields['Device ID #']||'#'+d.id].join(' · ');
const blank=value=>!norm(value)||/^(?:n\/?a|unknown|—|-)$/i.test(String(value).trim());
const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
function dateValue(value){
 if(blank(value))return null;
 const text=String(value).trim();
 // Imported dates can be ISO or US-formatted; compare actual calendar dates.
 const match=text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
 const timestamp=Date.parse(match?`${match[3]}-${match[1].padStart(2,'0')}-${match[2].padStart(2,'0')}`:text);
 return Number.isFinite(timestamp)?timestamp:null;
}
function deviceSortValue(d,key){
 if(key==='device')return displayDevice(d);
 if(key==='status')return d.status;
 if(key==='Estimated Value (USD)')return deviceValueCents(d.fields);
 if(key==='Device Model')return valuation(d.fields)['Device Model']||null;
 const value=d.fields[key];
 if(key==='Date Assigned')return dateValue(value);
 if(key==='Phone Number')return blank(value)?null:phone(value)||null;
 return blank(value)?null:String(value).trim();
}
export function matchingDeviceRows(records,filter='All devices',query='',sortKey='',direction='asc'){
 const term=norm(query),digits=phone(query);
 const results=records.filter(d=>filters[filter](d)&&(
  Object.entries({...d.fields,...valuation(d.fields)}).some(([k,v])=>!secret(k)&&norm(v).includes(term))||
  (digits.length>=3&&!/[a-z]/i.test(query)&&phone(d.fields['Phone Number']).includes(digits))));
 if(!deviceColumns.some(([key])=>key===sortKey))return results;
 return results.sort((a,b)=>{
  const av=deviceSortValue(a,sortKey),bv=deviceSortValue(b,sortKey);
  if(av==null||bv==null)return av==null?(bv==null?0:1):-1;
  const comparison=typeof av==='number'&&typeof bv==='number'?av-bv:collator.compare(String(av),String(bv));
  return comparison*(direction==='desc'?-1:1);
 });
}
// Explicit inventory-only allowlist: never include passwords or account credentials.
const csvColumns=[
 ['Device Type','What Type of Tech?'],['Device ID','Device ID #'],['Status','status'],
 ['Assigned User','Assigned User'],['Phone Number','Phone Number'],['Division','Division'],
 ['City and State','City and State'],['Date Assigned','Date Assigned'],
 ['IMEI','IMEI'],['Serial Number','Serial Number'],['Electronic Issued','ELECTRONIC ISSUED'],...valueKeys.map(k=>[k,k])
];
function csvCell(value){
 let text=String(value??'');
 // Prevent formula execution when opening untrusted spreadsheet cells.
 if(/^\s*[=+@-]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
 return '"'+text.replace(/"/g,'""')+'"';
}
export function companyDevicesCsv(rows){
 return '\uFEFF'+[
  csvColumns.map(([label])=>csvCell(label)).join(','),
  ...rows.map(d=>csvColumns.map(([,key])=>csvCell(key==='status'?d.status:key==='Device ID #'?(d.fields[key]||'#'+d.id):key==='What Type of Tech?'?(d.fields[key]||'Device'):valueKeys.includes(key)?valuation(d.fields)[key]:d.fields[key])).join(','))
 ].join('\r\n');
}
export async function deviceAccess(key){
 const encoder=new TextEncoder();
 const password=await crypto.subtle.importKey('raw',encoder.encode(key),'PBKDF2',false,['deriveBits']);
 const material=new Uint8Array(await crypto.subtle.deriveBits({
  name:'PBKDF2',hash:'SHA-256',salt:encoder.encode('2e76a191650e78cf4ce083a26225e026'),iterations:600000
 },password,512));
 // Only send the authentication half. The wrapping half stays in this browser.
 const proof=Array.from(material.slice(32),x=>x.toString(16).padStart(2,'0')).join('');
 const wrapping=await crypto.subtle.importKey('raw',material.slice(0,32),'AES-GCM',false,['decrypt']);
 const photoKey=await derivePhotoKey(material.slice(0,32));
 material.fill(0);
 async function open(request){
 const rows=await request({proof});
 const first=rows.find(row=>row.id===1);
 const [envelope,payload]=first.encrypted.split('.');
 const wrapped=Uint8Array.from(atob(envelope),c=>c.charCodeAt(0));
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:wrapped.slice(0,12)},wrapping,wrapped.slice(12));
 const aes=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt','encrypt']);
 new Uint8Array(bytes).fill(0);
 const records=await Promise.all(rows.map(async ({encrypted,...row})=>{
  const raw=Uint8Array.from(atob(row.id===1?payload:encrypted),c=>c.charCodeAt(0));
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:new TextEncoder().encode(String(row.id))},aes,raw.slice(12));
  return {...row,fields:JSON.parse(new TextDecoder().decode(plain))};
 }));
 async function encrypt(id,fields){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const raw=encoder.encode(JSON.stringify(fields));
  if(raw.length>48000)throw Error('Device details are too long. Shorten the fields and retry.');
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(String(id))},aes,raw);
  return btoa(String.fromCharCode(...iv,...new Uint8Array(ciphertext)));
 }
 return {proof,records,encrypt,photoKey};
 }
 return {proof,open};
}
export async function unlock(key,request){return (await deviceAccess(key)).open(request)}
export function deviceRegistry({content,small,showSmall,esc,toast,render,drivers,endpoint,workspaceLock=null,workspaceUnlocked=null}){
 let session,query='',filter='All devices',sortKey='',sortDirection='asc',timer,generation=0,updatedAt=null;
 async function request(body){
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!r.ok)throw Error(r.status===403?'Check your company password.':r.status===409?'Device records changed elsewhere. Lock and reopen to refresh.':'Device request failed. Please retry.');
  return r.json();
 }
 function closeDetails(){if(small.querySelector('#device-detail')){if(small.open)small.close();small.replaceChildren()}}
 async function connect(access){const id=++generation;const next=await access.open(request);if(id!==generation)throw Error('Session changed');if(session&&small.open&&small.querySelector('#device-detail'))throw Error('Finish editing before refreshing');session=next;updatedAt=new Date().toISOString();resetTimer()}
 function snapshot(){return session?{records:session.records,updatedAt}:null}
 function lock(){
  generation++;
  clearTimeout(timer);
  session=null;updatedAt=null;query='';filter='All devices';sortKey='';sortDirection='asc';
  closeDetails()
 }
 function resetTimer(){
  clearTimeout(timer);
  if(workspaceLock)return;
  timer=setTimeout(()=>{lock();render()},15*60*1000);
 }
 function results(){return matchingDeviceRows(session.records,filter,query,sortKey,sortDirection)}
 function download(){
  const rows=results();
  const url=URL.createObjectURL(new Blob([companyDevicesCsv(rows)],{type:'text/csv;charset=utf-8;'}));
  const a=document.createElement('a');
  a.href=url;a.download='CCS-company-devices.csv';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast(`Exported ${rows.length} matching devices.`);
 }
 function list(){
  const rows=results(), totals=deviceValueSummary(rows);
  return `<div style="padding:12px 20px">${filter} · ${rows.length} of ${session.records.length} · Estimated value of matching records: <b>${totals.priced?valueMoney(totals.valueCents):'Not priced'}</b> · ${totals.priced} priced, ${totals.unpriced} unpriced</div>
  <div class="table-wrap"><table><thead><tr>${deviceColumns.map(([key,title])=>`<th aria-sort="${sortKey===key?(sortDirection==='asc'?'ascending':'descending'):'none'}"><div class="column-controls"><button type="button" class="sort-button" data-device-sort="${esc(key)}" title="Sort ${title}">${title} <span aria-hidden="true">${sortKey===key?(sortDirection==='asc'?'↑':'↓'):'↕'}</span></button></div></th>`).join('')}</tr></thead>
  <tbody>${rows.map(({id,status,fields:f})=>`<tr data-device="${id}" style="cursor:pointer"><td><button class="link">${esc(f['What Type of Tech?']||'Device')} · ${esc(f['Device ID #']||'#'+id)}</button></td>
  <td>${esc(valuation(f)['Device Model']||'Not identified')}</td><td><b style="color:${colors[status]}">${status}</b></td>${['Assigned User','Phone Number','Division','City and State','Date Assigned'].map(k=>`<td>${esc(f[k]||'—')}</td>`).join('')}<td>${esc(valueMoney(deviceValueCents(f)))}</td></tr>`).join('')||'<tr><td colspan="9">No matching devices. Try another search or select All devices.</td></tr>'}</tbody></table></div>`;
 }
 function page(){
  if(!session&&workspaceLock)return `<section class="card"><div class="card-head"><div><h2>${workspaceUnlocked()?'Company devices unavailable':'Unlock asset workspace'}</h2><p>${workspaceUnlocked()?'Retry loading device inventory.':'One company password unlocks Overview, Devices and Supplies.'}</p></div><button class="primary" data-overview-unlock="true">${workspaceUnlocked()?'Retry inventory':'Unlock workspace'}</button></div></section>`;
  if(!session)return `<section class="card"><div class="card-head"><div><h2>Unlock company devices</h2><p>Contains private account details. Locks after 15 minutes of inactivity or when you leave this tab.</p></div></div>
  <form id="unlock-devices" class="stack" style="padding:22px;max-width:520px"><label>Company password<input type="password" autocomplete="off" required></label><button class="primary">Unlock devices</button></form></section>`;
  return `<div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))">${Object.entries(filters).map(([name,test])=>`<button class="stat" data-device-filter="${name}" ${name==='Phones missing IMEI'?'title="Phones with missing, incomplete or invalid 15-digit IMEI"':''} aria-pressed="${filter===name}" style="color:${colors[name]||'#77d6ff'};border-color:currentColor;${filter===name?'outline:2px solid currentColor;outline-offset:2px':''}"><span class="stat-label" style="color:inherit">${name==='Inactive'?'Inactive — to be reassigned':name}</span><strong style="color:inherit">${session.records.filter(test).length}</strong></button>`).join('')}</div>
  <section class="card"><div class="card-head"><input type="search" aria-label="Search devices" id="device-search" value="${esc(query)}" placeholder="Search by user, model, phone, ID, IMEI, serial or location…" style="flex:1;min-width:0"><button type="button" id="device-export" title="Download matching devices without passwords or account credentials">Download CSV</button><button class="primary" id="device-add">+ Add device</button>${workspaceLock?'<button data-overview-unlock="true">Refresh</button>':''}<button id="device-lock">${workspaceLock?'Lock workspace':'Lock'}</button></div><div id="device-list">${list()}</div></section>`;
 }
 function editor(d){
  const current=session;
  const original=d?.fields||{};
  const keys=[...new Set([...Object.keys(current.records[0]?.fields||{}),...Object.keys(original)])].filter(k=>k!=='Task'&&!valueKeys.includes(k));
  const estimate=valuation(original);
  const choices=(values,value)=>values.map(x=>`<option ${x===value?'selected':''}>${x}</option>`).join('');
  const labels={'What Type of Tech?':'Device type','Images':'Images (links or references)','ELECTRONIC ISSUED':'Electronic issued','Date Assigned':'Date assigned','ICloud Email':'iCloud email'};
  const inputs=keys.map(k=>{
   const value=original[k]||'';
   const control=k==='What Type of Tech?'?`<select name="type" ${d?'':'required'}><option value="">Select type</option>${choices(['Phone','Computer','Other','Unknown'],value)}</select>`:
    `<input name="${esc(k)}" type="${secret(k)?'password':'text'}" autocomplete="${secret(k)?'new-password':'off'}" ${k==='Assigned User'?'list="device-drivers"':''} value="${esc(value)}">`;
   return `<label>${esc(labels[k]||k)}${control}</label>`;
  }).join('');
  showSmall(d?'Edit device':'Add device',`<form id="device-detail" autocomplete="off" class="stack">
   <label>Status<select name="status">${choices(statuses,d?.status||'Unknown')}</select></label>
   <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:16px">${inputs}</div>
   ${photoPickerMarkup(true)}
   <section class="stack" style="border:1px solid #487991;border-radius:10px;padding:14px">
    <h3>Device value · online price estimate</h3>
    <label>Manufacturer and exact model<input name="deviceModel" value="${esc(estimate['Device Model'])}" placeholder="e.g. iPhone 16 128 GB or Lenovo IdeaPad 3i"></label>
    <div class="actions"><button type="button" data-price-lookup="amazon">Look up on Amazon ↗</button><button type="button" data-price-lookup="web">Search other retailers ↗</button></div>
    <p data-price-status class="muted">Known phone models can be identified from an IMEI. Enter the exact model or use the IMEI lookup below. Compare the current listing and verify storage and condition.</p><button type="button" data-identify-imei>Identify model from IMEI</button>
    <label>Estimated value (USD, total for this record)<input name="estimateValue" type="number" min="0" max="1000000" step="0.01" value="${esc(estimate['Estimated Value (USD)'])}" placeholder="Not priced"></label>
    <label>Price source (HTTPS listing URL)<input name="priceSource" type="url" value="${esc(estimate['Price Source'])}" placeholder="https://…"></label>
    <label>Price checked<input name="priceDate" type="date" value="${esc(estimate['Price Checked'])}"></label>
    <label>Price basis / condition<input name="priceBasis" value="${esc(estimate['Price Basis'])}" placeholder="New replacement price, refurbished comparable, etc."></label>
    ${d?'':'<label style="display:flex;align-items:center;gap:10px"><input type="checkbox" name="unpriced" style="width:auto">Save unpriced if model or cost is not known</label>'}
   </section>
   <datalist id="device-drivers">${drivers().map(x=>`<option value="${esc(x.name)}"></option>`).join('')}</datalist>
   <div role="alert" style="color:#ff9096"></div>
   <div style="display:flex;gap:10px"><button type="button" data-cancel-device>Cancel</button><button type="submit" class="primary" style="flex:1">${d?'Save changes':'Add device'}</button></div></form>`);
  const form=small.querySelector('#device-detail');
  const picker=mountPhotoPicker(form.querySelector('[data-asset-photo-picker]'),{isCurrent:()=>current===session&&small.open});
  const modelInput=form.elements.deviceModel,valueInput=form.elements.estimateValue,sourceInput=form.elements.priceSource,dateInput=form.elements.priceDate,basisInput=form.elements.priceBasis;
  const priceStatus=form.querySelector('[data-price-status]');
  let modelSource=estimate['Model Source']||'';
  let detectedModel=estimate['Device Model']||'';
  function identifyPhone(force=false){
   if(form.elements.type?.value!=='Phone')return;
   const quote=phoneValuationFromImei(form.elements.IMEI?.value);
   if(!quote){if(force)priceStatus.textContent='No match in the local TAC catalog. Verify the 15-digit IMEI or enter the model manually.';return}
   if(!force&&(modelInput.value.trim()||valueInput.value!==''))return;
   modelInput.value=quote['Device Model'];detectedModel=modelInput.value;modelSource=quote['Model Source'];
   valueInput.value=quote['Estimated Value (USD)'];sourceInput.value=quote['Price Source'];dateInput.value=quote['Price Checked'];basisInput.value=quote['Price Basis'];
   priceStatus.textContent='Model identified from IMEI type allocation code. Amazon Renewed comparable added; verify storage and condition.';
   updateLookup();
  }
  function updateLookup(){
   const model=modelInput.value.trim();
   form.querySelectorAll('[data-price-lookup]').forEach(b=>b.disabled=!model);
  }
  function applyComparable(){
   const quote=comparable(modelInput.value);
   if(quote){valueInput.value=quote['Estimated Value (USD)'];sourceInput.value=quote['Price Source'];dateInput.value=quote['Price Checked'];basisInput.value=quote['Price Basis'];priceStatus.textContent='Dated comparable found. Check current price and configuration on Amazon before saving.';}
   else{valueInput.value='';sourceInput.value='';dateInput.value='';basisInput.value='';priceStatus.textContent='No verified stored comparable. Open Amazon or another retailer and enter the current price.';}
  }
  updateLookup();
  form.querySelector('[data-identify-imei]').onclick=()=>identifyPhone(true);
  form.elements.IMEI?.addEventListener('change',()=>identifyPhone());
  form.elements.type?.addEventListener('change',()=>identifyPhone());
  modelInput.addEventListener('change',()=>{if(norm(modelInput.value)!==norm(detectedModel)){modelSource='';detectedModel=modelInput.value;applyComparable()}});
  modelInput.addEventListener('input',updateLookup);
  form.querySelectorAll('[data-price-lookup]').forEach(button=>button.onclick=()=>{
   const url=retailerUrl(modelInput.value,button.dataset.priceLookup);
   if(url){window.open(url,'_blank','noopener,noreferrer');priceStatus.textContent='Compare the exact model and condition, then enter the listing price and paste the source URL.';}
  });
  valueInput.addEventListener('input',()=>{dateInput.value=new Date().toLocaleDateString('en-CA');if(basisInput.value===estimate['Price Basis']||basisInput.value.includes('comparable'))basisInput.value='User-entered comparable price';});
  form.oninput=resetTimer;
  form.querySelector('[data-cancel-device]').onclick=()=>d?details(d):small.close();
  form.onsubmit=async event=>{
   event.preventDefault();event.stopPropagation();
   if(current!==session||form.inert)return;
   resetTimer();
   const values=new FormData(form),status=values.get('status');
   const fields={...original,Task:original.Task??({Active:':white_check_mark:',Inactive:':no_entry_sign:'}[status]||'')};
   for(const k of keys)fields[k]=values.get(k==='What Type of Tech?'?'type':k);
   const error=form.querySelector('[role=alert]');
   const price=String(values.get('estimateValue')||'').trim(),model=String(values.get('deviceModel')||'').trim(),source=String(values.get('priceSource')||'').trim();
   if(price&&(!model||!/^\d+(?:\.\d{1,2})?$/.test(price)||Number(price)>1000000)){error.textContent='Enter an exact device model and a valid estimated value.';return}
   if(source&&!safePriceUrl(source)){error.textContent='Enter a valid HTTPS price source URL.';return}
   if(!d&&!price&&!values.get('unpriced')){error.textContent='Look up the device cost, or confirm that this record should be saved unpriced.';return}
   Object.assign(fields,{'Device Model':model,'Model Source':model&&norm(model)===norm(detectedModel)?modelSource:'','Estimated Value (USD)':price?Number(price).toFixed(2):'','Price Source':price?source:'','Price Checked':price?(String(values.get('priceDate')||'')||new Date().toISOString().slice(0,10)):'','Price Basis':price?(String(values.get('priceBasis')||'').trim()||'User-entered estimate'):''});
   const identifiers=['Device ID #','Serial Number','IMEI','Phone Number'];
   if(!identifiers.some(k=>norm(fields[k]))){error.textContent='Enter a device ID, serial number, IMEI or phone number.';return}
   for(const k of identifiers.slice(0,3)){
    const key=norm(fields[k]);
    if(key&&key!==norm(original[k])&&current.records.some(x=>x!==d&&norm(x.fields[k])===key)){
     error.textContent='Another device already has this '+k+'. Check the existing device before saving.';return;
    }
   }
   if(picker.busy()){error.textContent="Wait for photos to finish preparing.";return}
   const pendingPhotos=picker.pending();
   form.inert=true;
   try{
    const id=d?.id??Math.max(...current.records.map(x=>x.id))+1;
    const encrypted=await current.encrypt(id,fields);
    if(current!==session||!form.isConnected)return;
    const notice=deviceNotice(d,fields);
    const {delivery,...result}=await request({proof:current.proof,id,status,version:d?.version??0,encrypted,notice});
    if(current!==session)return;
    if(d)Object.assign(d,result,{fields});
    else{current.records.unshift({...result,fields});query='';filter='All devices'}
    const savedRecord=d||current.records.find(x=>x.id===id);
    const photoResult=await savePhotoQueue(photoClient(current,endpoint.replace('company-devices','asset-photos'),'device',id),pendingPhotos,()=>current===session);
    if(current!==session)return;
    updatedAt=new Date().toISOString();
    if(form.isConnected)small.close();
    render();
    const saved=d?'Device updated':'Device added';
    if(photoResult.failed.length){details(savedRecord,photoResult.failed);toast(saved+' · '+photoResult.failed.length+' photo(s) not saved; retry in Photos'+(notice&&delivery!=='sent'?' · Slack delivery unconfirmed':''));}
    else if(notice&&delivery!=='sent')showSmall(saved,'<p>The device was saved. Slack delivery could not be confirmed. Check #technology-requests before following up.</p>');
    else toast(saved+(photoResult.saved?' · '+photoResult.saved+' photo(s) saved':'')+(delivery==='sent'?' · Sent to #technology-requests':''));
   }catch(err){error.textContent=err.message}finally{form.inert=false}
  };
 }
 function details(d,initialPhotos=[]){
  const photoSession=session;
  const estimate=valuation(d.fields), source=safePriceUrl(estimate['Price Source']),modelSource=safePriceUrl(estimate['Model Source']);
  const user=norm(d.fields['Assigned User']);
  const matches=drivers().filter(x=>user&&norm(x.name)===user&&!x.mergedInto);
  const welcome=deviceWelcomeValues(d.fields);
  showSmall('Device details',`<div id="device-detail" class="stack"><div><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><h3 style="margin:0">${esc(d.fields['Assigned User']||'No assigned user')}</h3><button type="button" class="compact" data-welcome-letter aria-expanded="false">Welcome letter PDF ↓</button></div>
  <div data-welcome-options hidden style="margin-top:12px;padding:12px;border:1px solid #456274;border-radius:8px"><p style="margin-top:0">Prefills the employee name and phone number. Signature and signing date remain blank.</p>${norm(d.fields['What Type of Tech?'])!=='phone'?'<p class="muted">This letter is written for company mobile devices. Unrecorded phone details will be left blank.</p>':''}
  ${welcome.passcode?'<p class="muted">Use the passcode-free copy for Slack. The private copy includes the device passcode; share it securely, never in Slack.</p>':''}
  <div class="actions"><button type="button" class="primary" data-welcome-download="safe">${welcome.passcode?'Download without passcode':'Download PDF'}</button>${welcome.passcode?'<button type="button" data-welcome-download="private">Include passcode (private)</button>':''}</div></div>
  ${matches.length===1?`<button class="link" data-edit-driver="${esc(matches[0].id)}">Open driver record →</button>`:''}</div>
  <button class="primary" data-edit-device>Edit device</button><div>Current status · <b style="color:${colors[d.status]}">${d.status}</b></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap">${statuses.map(s=>`<button data-status-device="${s}" style="border-color:${colors[s]};color:${colors[s]}" ${s===d.status?'disabled':''}>${s}</button>`).join('')}</div>
  ${photoPickerMarkup()}
  <h3>Device valuation</h3><div><strong>${esc(valueMoney(deviceValueCents(d.fields)))}</strong> · ${esc(estimate['Device Model']||'Model not recorded')}</div>
  <p class="muted">${esc(estimate['Price Basis']||'No comparable price recorded')}${estimate['Price Checked']?' · '+esc(estimate['Price Checked']):''}</p>
  ${modelSource?`<a href="${esc(modelSource)}" target="_blank" rel="noopener noreferrer">Model identification (IMEI type code) ↗</a>`:''}
  ${source?`<a href="${esc(source)}" target="_blank" rel="noopener noreferrer">View price source ↗</a>`:''}
  <h3>Device information</h3><dl style="display:grid;grid-template-columns:38% 1fr;gap:14px;overflow-wrap:anywhere">${Object.entries(d.fields).filter(([k])=>!valueKeys.includes(k)).map(([k,v])=>`<dt class="muted">${k==="Task"?"Initial task":esc(k)}</dt><dd style="margin:0">${v&&secret(k)?`<button data-reveal-device="${esc(k)}">Reveal</button><span></span>`:esc(v||'—')}</dd>`).join('')}</dl></div>`);
  const panel=small.querySelector('#device-detail');
  mountPhotoPicker(panel.querySelector('[data-asset-photo-picker]'),{client:photoClient(photoSession,endpoint.replace('company-devices','asset-photos'),'device',d.id),initial:initialPhotos,isCurrent:()=>photoSession===session&&small.open});
  panel.onclick=async e=>{
   resetTimer();
   const b=e.target.closest('button');if(!b)return;
   if(b.hasAttribute("data-edit-device"))return editor(d);
   if(b.hasAttribute('data-welcome-letter')){
    const options=panel.querySelector('[data-welcome-options]');options.hidden=!options.hidden;b.setAttribute('aria-expanded',String(!options.hidden));return;
   }
   if(b.dataset.welcomeDownload){
    const current=session;
    if(!current||!panel.isConnected)return;
    const includePasscode=b.dataset.welcomeDownload==='private';
    b.disabled=true;
    try{
     const response=await fetch('./technology-welcome-template.pdf?v=1');
     if(!response.ok)throw Error('Could not load the welcome letter. Please retry.');
     const template=await response.arrayBuffer();
     if(current!==session||!panel.isConnected||!small.open)return;
     const pdf=buildDeviceWelcomeLetter(template,d.fields,{includePasscode});
     const url=URL.createObjectURL(new Blob([pdf],{type:'application/pdf'}));
     const a=document.createElement('a');a.href=url;a.download=welcomeLetterFilename(d.fields,d.id,includePasscode);document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
     toast('Welcome letter downloaded.');
    }catch(error){toast(error.message)}finally{b.disabled=false}
    return;
   }
   const k=b.dataset.revealDevice,status=b.dataset.statusDevice;
   if(k){
    const hide=b.textContent==='Hide';
    b.nextElementSibling.textContent=hide?'':' '+d.fields[k];
    b.textContent=hide?'Reveal':'Hide';
   }
   if(status){
    const current=session;
    panel.inert=true;
    try{
     const update=await request({proof:current.proof,id:d.id,version:d.version,status});
     if(current!==session)return;
     Object.assign(d,update);updatedAt=new Date().toISOString();
     if(small.open&&panel.isConnected)small.close();
     render();toast('Device marked '+status);
    }catch(err){toast(err.message)}finally{panel.inert=false}
   }
  };
 }
 small.addEventListener('close',()=>{if(!small.open&&small.querySelector('#device-detail'))small.replaceChildren()});
 content.addEventListener('submit',async e=>{
  if(e.target.id!=='unlock-devices')return;
  e.preventDefault();e.stopPropagation();
  const input=e.target.querySelector('input'),button=e.target.querySelector('button'),id=++generation;
  button.disabled=true;
  try{
   const next=await unlock(input.value,request);
   if(id===generation){session=next;updatedAt=new Date().toISOString();resetTimer();render()}
  }catch(err){toast(err.message)}finally{button.disabled=false;input.value=''}
 });
 content.addEventListener('input',e=>{
  if(e.target.id!=='device-search')return;
  resetTimer();query=e.target.value;content.querySelector('#device-list').innerHTML=list();
 });
 content.addEventListener('click',e=>{
  if(!session)return;
  resetTimer();
  const sort=e.target.closest('[data-device-sort]');
  if(sort){
   const key=sort.dataset.deviceSort;
   if(sortKey===key)sortDirection=sortDirection==='asc'?'desc':'asc';
   else{sortKey=key;sortDirection='asc'}
   const listElement=content.querySelector('#device-list');
   listElement.innerHTML=list();
   [...listElement.querySelectorAll('[data-device-sort]')].find(button=>button.dataset.deviceSort===key)?.focus();
   return;
  }
  if(e.target.closest('#device-export')){download();return}
  const row=e.target.closest('[data-device]'),card=e.target.closest('[data-device-filter]');
  if(row)details(session.records.find(d=>d.id===Number(row.dataset.device)));
  if(card){filter=card.dataset.deviceFilter;render()}
  if(e.target.id==='device-add')editor();
  if(e.target.id==='device-lock'){if(workspaceLock)workspaceLock();else{lock();render()}}
 });
 return {page,lock,connect,snapshot,closeDetails};
}

export function deviceNotice(device,fields){
 const previous=device?.fields['Assigned User']||'',user=fields['Assigned User']||'';
 if(device&&(!norm(user)||norm(previous)===norm(user)))return undefined;
 return {previous,user,type:fields['What Type of Tech?'],code:fields['Device ID #'],
  phone:fields['Phone Number'],division:fields.Division,location:fields['City and State'],date:fields['Date Assigned']};
}
