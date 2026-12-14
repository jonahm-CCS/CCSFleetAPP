const statuses=['Active','Inactive','Unknown'];
const colors={Active:'#63dfa0',Inactive:'#ff9096',Unknown:'#ffd078'};
const secret=k=>/\bPW$/i.test(k);
const norm=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
const phone=s=>String(s||'').replace(/\D/g,'');
const filters={
 'All devices':()=>true,
 ...Object.fromEntries(statuses.map(s=>[s,d=>d.status===s])),
 Phones:d=>d.fields['What Type of Tech?']==='Phone',
 Computers:d=>d.fields['What Type of Tech?']==='Computer',
 'Type missing':d=>!d.fields['What Type of Tech?'],
 'No assigned user':d=>!norm(d.fields['Assigned User'])
};
export async function unlock(key,request){
 const encoder=new TextEncoder();
 const password=await crypto.subtle.importKey('raw',encoder.encode(key),'PBKDF2',false,['deriveBits']);
 const material=new Uint8Array(await crypto.subtle.deriveBits({
  name:'PBKDF2',hash:'SHA-256',salt:encoder.encode('2e76a191650e78cf4ce083a26225e026'),iterations:600000
 },password,512));
 // Only send the authentication half. The wrapping half stays in this browser.
 const proof=Array.from(material.slice(32),x=>x.toString(16).padStart(2,'0')).join('');
 const rows=await request({proof});
 const first=rows.find(row=>row.id===1);
 const [envelope,payload]=first.encrypted.split('.');
 const wrapped=Uint8Array.from(atob(envelope),c=>c.charCodeAt(0));
 const wrapping=await crypto.subtle.importKey('raw',material.slice(0,32),'AES-GCM',false,['decrypt']);
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:wrapped.slice(0,12)},wrapping,wrapped.slice(12));
 const aes=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
 const records=await Promise.all(rows.map(async ({encrypted,...row})=>{
  const raw=Uint8Array.from(atob(row.id===1?payload:encrypted),c=>c.charCodeAt(0));
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:new TextEncoder().encode(String(row.id))},aes,raw.slice(12));
  return {...row,fields:JSON.parse(new TextDecoder().decode(plain))};
 }));
 return {proof,records};
}
export function deviceRegistry({content,small,showSmall,esc,toast,render,drivers,endpoint}){
 let session,query='',filter='All devices',timer,generation=0;
 async function request(body){
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!r.ok)throw Error(r.status===403?'Check your company password.':r.status===409?'Status changed elsewhere. Lock and reopen to refresh.':'Device request failed. Please retry.');
  return r.json();
 }
 function lock(){
  generation++;
  clearTimeout(timer);
  session=null;query='';filter='All devices';
  if(small.querySelector('#device-detail')){small.close();small.replaceChildren()}
 }
 function resetTimer(){
  clearTimeout(timer);
  timer=setTimeout(()=>{lock();render()},15*60*1000);
 }
 function list(){
  const results=session.records.filter(d=>filters[filter](d)&&(
   Object.entries(d.fields).some(([k,v])=>!secret(k)&&norm(v).includes(norm(query)))||
   (phone(query).length>=3&&!/[a-z]/i.test(query)&&phone(d.fields['Phone Number']).includes(phone(query)))));
  return `<div style="padding:12px 20px">${filter} · ${results.length} of ${session.records.length}</div>
  <div class="table-wrap"><table><thead><tr><th>Device / ID</th><th>Status</th><th>Assigned user</th><th>Phone</th><th>Division</th><th>City and state</th><th>Assigned</th></tr></thead>
  <tbody>${results.map(({id,status,fields:f})=>`<tr data-device="${id}" style="cursor:pointer"><td><button class="link">${esc(f['What Type of Tech?']||'Device')} · ${esc(f['Device ID #']||'#'+id)}</button></td>
  <td><b style="color:${colors[status]}">${status}</b></td>${['Assigned User','Phone Number','Division','City and State','Date Assigned'].map(k=>`<td>${esc(f[k]||'—')}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="7">No matching devices. Try another search or select All devices.</td></tr>'}</tbody></table></div>`;
 }
 function page(){
  if(!session)return `<section class="card"><div class="card-head"><div><h2>Unlock company devices</h2><p>Contains private account details. Locks after 15 minutes of inactivity or when you leave this tab.</p></div></div>
  <form id="unlock-devices" class="stack" style="padding:22px;max-width:520px"><label>Company password<input type="password" autocomplete="off" required></label><button class="primary">Unlock devices</button></form></section>`;
  return `<div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))">${Object.entries(filters).map(([name,test])=>`<button class="stat" data-device-filter="${name}" aria-pressed="${filter===name}" style="color:${colors[name]||'#77d6ff'};border-color:currentColor;${filter===name?'outline:2px solid currentColor;outline-offset:2px':''}"><span class="stat-label" style="color:inherit">${name}</span><strong style="color:inherit">${session.records.filter(test).length}</strong></button>`).join('')}</div>
  <section class="card"><div class="card-head"><input type="search" aria-label="Search devices" id="device-search" value="${esc(query)}" placeholder="Search by user, phone, ID, IMEI, serial or location…" style="flex:1;min-width:0"><button id="device-lock">Lock</button></div><div id="device-list">${list()}</div></section>`;
 }
 function details(d){
  const user=norm(d.fields['Assigned User']);
  const matches=drivers().filter(x=>user&&norm(x.name)===user&&!x.mergedInto);
  showSmall('Device details',`<div id="device-detail" class="stack"><div><h3>${esc(d.fields['Assigned User']||'No assigned user')}</h3>
  ${matches.length===1?`<button class="link" data-edit-driver="${esc(matches[0].id)}">Open driver record →</button>`:''}</div>
  <div>Current status · <b style="color:${colors[d.status]}">${d.status}</b></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap">${statuses.map(s=>`<button data-status-device="${s}" style="border-color:${colors[s]};color:${colors[s]}" ${s===d.status?'disabled':''}>${s}</button>`).join('')}</div>
  <h3>Original record</h3><dl style="display:grid;grid-template-columns:38% 1fr;gap:14px;overflow-wrap:anywhere">${Object.entries(d.fields).map(([k,v])=>`<dt class="muted">${esc(k)}</dt><dd style="margin:0">${v&&secret(k)?`<button data-reveal-device="${esc(k)}">Reveal</button><span></span>`:esc(v||'—')}</dd>`).join('')}</dl></div>`);
  const panel=small.querySelector('#device-detail');
  panel.onclick=async e=>{
   resetTimer();
   const b=e.target.closest('button');if(!b)return;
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
     Object.assign(d,update);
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
   if(id===generation){session=next;resetTimer();render()}
  }catch(err){toast(err.message)}finally{button.disabled=false;input.value=''}
 });
 content.addEventListener('input',e=>{
  if(e.target.id!=='device-search')return;
  resetTimer();query=e.target.value;content.querySelector('#device-list').innerHTML=list();
 });
 content.addEventListener('click',e=>{
  if(!session)return;
  resetTimer();
  const row=e.target.closest('[data-device]'),card=e.target.closest('[data-device-filter]');
  if(row)details(session.records.find(d=>d.id===Number(row.dataset.device)));
  if(card){filter=card.dataset.deviceFilter;render()}
  if(e.target.id==='device-lock'){lock();render()}
 });
 return {page,lock};
}
