import {derivePhotoKey,photoClient,photoPickerMarkup,mountPhotoPicker,savePhotoQueue} from './asset-photos.js?v=1';
const encoder=new TextEncoder();
const decoder=new TextDecoder();
const bytesToBase64=bytes=>btoa(String.fromCharCode(...bytes));
const base64ToBytes=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const number=n=>Number(n||0).toLocaleString('en-US');
const stockValue=i=>Number.isSafeInteger(i.inventoryValueCents)&&i.inventoryValueCents>=0?i.inventoryValueCents:i.quantity*i.unitCostCents;
const lineValue=l=>Number.isSafeInteger(l.lineValueCents)?l.lineValueCents:l.quantity*l.unitCostCents;
const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(cents||0)/100);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const sum=(items,fn)=>items.reduce((n,item)=>n+fn(item),0);
const lower=value=>String(value??'').toLowerCase();
const dateText=value=>value?new Date(value+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'—';
const itemLabel=i=>i.name+(i.variant?' · '+i.variant:'');
const isLow=i=>!i.placeholder&&i.quantity<=i.lowStock;
export async function supplyAccess(password){
 const source=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
 const material=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encoder.encode('2e76a191650e78cf4ce083a26225e026'),iterations:600000},source,512));
 const proof=Array.from(material.slice(32),x=>x.toString(16).padStart(2,'0')).join('');
 // Domain separation: warehouse access notes have their own key, not the device wrapping key.
 const root=await crypto.subtle.importKey('raw',material.slice(0,32),'HKDF',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('ccs-company-supplies-v1'),info:encoder.encode('warehouse-access-notes')},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const photoKey=await derivePhotoKey(material.slice(0,32));
 material.fill(0);
 return {proof,photoKey,async encrypt(value,id){
  if(!value.trim())return '';
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(id)},key,encoder.encode(value.trim()));
  return 'v1.'+bytesToBase64(new Uint8Array([...iv,...new Uint8Array(payload)]));
 },async decrypt(value,id){
  if(!value)return '';
  if(!value.startsWith('v1.'))throw Error('Unsupported access-note format.');
  const bytes=base64ToBytes(value.slice(3));
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encoder.encode(id)},key,bytes.slice(12));
  return decoder.decode(data);
 }};
}
export function supplySummary(state,warehouses=state.warehouses){
 const ids=new Set(warehouses.map(w=>w.id)),items=state.items.filter(i=>ids.has(i.warehouseId));
 return {warehouses:warehouses.filter(w=>w.kind==='Warehouse').length,locations:warehouses.length,items:items.length,units:sum(items,i=>i.quantity),value:sum(items,stockValue),low:items.filter(isLow).length,unverified:items.filter(i=>!i.verified).length,expected:items.filter(i=>i.placeholder).length,stocked:new Set(items.filter(i=>!i.placeholder).map(i=>i.warehouseId)).size};
}
export function supplyScope(state,{regionId='',warehouseId=''}={}){
 return state.warehouses.filter(w=>(!regionId||w.regionId===regionId)&&(!warehouseId||w.id===warehouseId));
}
export function supplyInventoryRows(state,scope={}){
 const warehouses=new Map(supplyScope(state,scope).map(w=>[w.id,w]));
 return state.items.filter(i=>warehouses.has(i.warehouseId)).map(i=>{
  const w=warehouses.get(i.warehouseId),r=state.regions.find(r=>r.id===w.regionId);
  return {item:i,warehouse:w,region:r};
 }).sort((a,b)=>(a.region?.name||'').localeCompare(b.region?.name||'',undefined,{numeric:true})||a.warehouse.name.localeCompare(b.warehouse.name)||itemLabel(a.item).localeCompare(itemLabel(b.item),undefined,{numeric:true}));
}
export function supplyHistoryRows(state,{regionId='',warehouseId='',search='',deliveries=true}={}){
 const q=lower(search).trim();
 return state.movements.filter(m=>(deliveries?m.kind==='Delivery':m.kind!=='Delivery')&&(!regionId||m.regionId===regionId)&&(!warehouseId||m.warehouseId===warehouseId)&&(!q||lower([m.destinationName,m.property,m.destinationType,m.address,m.recipient,m.contactPhone,m.warehouseName,m.actor,m.date,...m.lines.map(itemLabel)].join(' ')).includes(q))).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
}
function csvText(headers,rows){return '\uFEFF'+[headers,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')}
export function supplyInventoryCsv(state,scope={}){
 const headers=['Region','Warehouse / office','Location type','Supply','Variant','Quantity on hand','Expected unit cost','On-hand value','Low-stock threshold','Stock status','Verified','Category scope','Last updated','Location ID','Item ID'];
 return csvText(headers,supplyInventoryRows(state,scope).map(({item:i,warehouse:w,region:r})=>[r?.name||'',w.name,w.kind,i.name,i.variant,i.quantity,(i.unitCostCents/100).toFixed(2),(stockValue(i)/100).toFixed(2),i.lowStock,i.placeholder?'Expected / not counted':i.quantity===0?'Out of stock':isLow(i)?'Low stock':'In stock',i.verified?'Yes':'No',i.categoryId?'Standard':'Location',i.updatedAt,w.id,i.id]));
}
function csvCell(value){let s=String(value??'');if(/^\s*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
export function supplyDeliveryCsv(deliveries,regions){
 const headers=['Delivery ID','Date','Source region','Source warehouse / office','Destination type','Destination name','Delivery address / handoff location','Receiving contact','Contact phone','Delivered by','Supply','Variant','Quantity','Unit cost','Line value','Notes'];
 return '\uFEFF'+[headers.map(csvCell).join(','),...deliveries.flatMap(d=>d.lines.map(l=>[d.id,d.date,regions.find(r=>r.id===d.regionId)?.name||'',d.warehouseName,d.destinationType||'Property',d.destinationName||d.property,d.address,d.recipient||'',d.contactPhone||'',d.actor,l.name,l.variant,l.quantity,(l.unitCostCents/100).toFixed(2),(lineValue(l)/100).toFixed(2),d.note].map(csvCell).join(',')))].join('\r\n');
}
export function supplyRegistry({content,small,showSmall,esc,toast,render,endpoint,workspaceLock=null,workspaceUnlocked=null}){
 let session=null,revision=0,state=null,tab='inventory',regionId='',warehouseId='',search='',ledgerRegion='',ledgerWarehouse='',timer,generation=0,updatedAt=null;
 const region=()=>state.regions.find(r=>r.id===regionId);
 const warehouse=()=>state.warehouses.find(w=>w.id===warehouseId);
 const itemsFor=id=>state.items.filter(i=>i.warehouseId===id).sort((a,b)=>itemLabel(a).localeCompare(itemLabel(b),undefined,{numeric:true,sensitivity:'base'}));
 function closeDetails(){if(small.querySelector('[data-supply-dialog]')){if(small.open)small.close();small.replaceChildren()}}
 async function connect(access){const attempt=++generation;const next=await request(access);if(attempt!==generation)throw Error('Session changed');if(session&&small.open&&small.querySelector('[data-supply-dialog]'))throw Error('Finish editing before refreshing');session=access;assign(next);resetTimer()}
 function snapshot(){return session?{state,updatedAt}:null}
 function lock(){
  ++generation;clearTimeout(timer);session=null;state=null;updatedAt=null;revision=0;tab='inventory';regionId='';warehouseId='';search='';ledgerRegion='';ledgerWarehouse='';
  closeDetails()
 }
 function resetTimer(){clearTimeout(timer);if(workspaceLock)return;timer=setTimeout(()=>{lock();render()},15*60*1000)}
 async function request(current,operation){
  let response;
  try{response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({proof:current.proof,...(operation?{operation,revision}:{})})})}catch{throw Error('Supplies connection lost. Retry the same request or refresh inventory.')}
  let data;try{data=await response.json()}catch{throw Error('Supplies response could not be confirmed. Retry safely.')}
  if(!response.ok)throw Object.assign(Error(data.error||'Unable to load supplies.'),{status:response.status});
  if(!data.payload||!Number.isSafeInteger(data.revision))throw Error('Invalid supplies response.');
  return data;
 }
 function assign(next){if(next.revision<revision)return;state=next.payload;revision=next.revision;updatedAt=new Date().toISOString()}
 function button(label,action,id='',primary=false,extra=''){return `<button type="button" class="${primary?'primary':''}" data-supply-action="${action}" data-supply-id="${esc(id)}" ${extra}>${label}</button>`}
 function stat(label,value,note=''){return `<div class="stat supply-stat"><span class="stat-label">${label}</span><strong>${value}</strong>${note?`<small>${note}</small>`:''}</div>`}
 function metrics(){
  const s=supplySummary(state);
  return `<div class="stats supply-stats">${stat('Regions',number(state.regions.length))}${stat('Warehouses',number(s.warehouses),number(s.locations-s.warehouses)+' office locations')}${stat('Recorded units',number(s.units),number(s.stocked)+' locations with counted or received stock')}${stat('Recorded value',money(s.value),s.unverified?'Includes unverified balances':'')}${stat('Low / out of stock',number(s.low))}${stat('Deliveries',number(state.movements.filter(m=>m.kind==='Delivery').length))}</div>`;
 }
 function sectionTabs(){return `<div class="supply-tabbar" role="group" aria-label="Company supplies navigation">${[['inventory','Warehouses'],['deliveries','Deliveries'],['activity','Stock activity']].map(([id,label])=>button(label,'tab',id,false,`aria-pressed="${tab===id}"`)).join('')}<div class="supply-spacer"></div>${button('↻ Refresh','refresh')}${button(workspaceLock?'Lock workspace':'Lock','lock')}</div>`}
 function stockCaption(s){return s.items?`${number(s.units)} units · ${money(s.value)} recorded`:'No inventory recorded'}
 function regionCards(){
  return `<section class="card supply-card"><div class="card-head"><div><h2>Regions</h2><p>Select a region to view its warehouses and office locations.</p></div><div class="supply-actions">${button('Export all inventory CSV ↓','export-inventory')}${button('+ Add region','region-new','',true)}</div></div><div class="supply-region-grid">${state.regions.map(r=>{
   const locations=state.warehouses.filter(w=>w.regionId===r.id),s=supplySummary(state,locations);
   return `<button class="supply-region" data-supply-action="region" data-supply-id="${esc(r.id)}"><span class="supply-region-top"><span class="supply-folder">▰</span></span><h3>${esc(r.name)}</h3><span>${s.warehouses} warehouses${s.locations>s.warehouses?' · '+(s.locations-s.warehouses)+' office':''}</span><strong>${stockCaption(s)}</strong><span class="supply-link">View locations →</span></button>`;
  }).join('')||'<div class="empty">Add a region to get started.</div>'}</div></section>`;
 }
 function locationCards(){
  const r=region(),locations=state.warehouses.filter(w=>w.regionId===r.id);
  return `<section class="card supply-card"><div class="card-head"><div><h2>${esc(r.name)}</h2><p>${locations.length} locations</p></div><div class="supply-actions">${button('Export region inventory CSV ↓','export-inventory')}${button('+ Add location','warehouse-new',r.id,true)}</div></div><div class="supply-location-grid">${locations.map(w=>{
   const s=supplySummary(state,[w]);
   return `<button class="supply-location" data-supply-action="warehouse" data-supply-id="${esc(w.id)}"><div class="supply-location-type"><span class="supply-folder">${w.kind==='Office'?'▤':'▦'}</span><span>${esc(w.kind)}</span>${s.low?`<span class="supply-alert">${s.low} low stock</span>`:''}</div><h3>${esc(w.name)}</h3><p>${esc(w.address||'Address not recorded')}</p><div class="supply-location-stock"><strong>${s.items?number(s.units):'—'}</strong><span>${s.items?number(s.items)+' item types · '+money(s.value):'No inventory recorded'}</span></div><span class="supply-link">Open location →</span></button>`;
  }).join('')||'<div class="empty">No locations in this region yet.</div>'}</div></section>`;
 }
 function warehouseView(){
  const w=warehouse(),items=itemsFor(w.id),s=supplySummary(state,[w]);
  const details=`<section class="card supply-card"><div class="card-head"><div><h2>${esc(w.name)}</h2><p>${esc(region().name)} · ${esc(w.kind)}</p></div>${button('Edit location','warehouse-edit',w.id)}</div><div class="supply-info-grid"><div class="supply-info"><span>Location name</span><strong>${esc(w.name)}</strong></div><div class="supply-info"><span>Address</span><strong>${esc(w.address||'Not recorded')}</strong></div><div class="supply-info"><span>Phone numbers</span><strong>${esc(w.phones||'Not recorded')}</strong></div><div class="supply-info"><span>Access information</span><strong id="supply-access-text">${w.access?'Protected · hidden':'Not recorded'}</strong>${w.access?button('Reveal access info','reveal-access',w.id):''}</div></div></section>`;
  return details+`<section class="card supply-card"><div class="card-head"><div><h2>${w.kind==='Office'?'Office supplies':'Warehouse inventory'}</h2><p>${items.length} supply categories · ${stockCaption(s)}${s.expected?' · '+s.expected+' expected / not counted':''}</p></div><div class="supply-actions">${button('Export location inventory CSV ↓','export-inventory')}${button('+ Add supplies','receive',w.id,true)}${button('Record delivery','deliver',w.id,true)}</div></div>${s.unverified?`<div class="supply-notice">Expected categories start at 0 until supplies are received or a physical count is recorded. Unverified quantities should be confirmed before reconciliation.</div>`:''}<div class="table-wrap"><table class="supply-inventory-table"><thead><tr><th>Supply category / variant</th><th>On hand</th><th>Expected unit cost</th><th>On-hand value</th><th>Stock status</th><th>Actions</th></tr></thead><tbody>${items.map(i=>`<tr><td><b>${esc(i.name)}</b>${i.variant?`<small>${esc(i.variant)}</small>`:''}</td><td><strong>${number(i.quantity)}</strong></td><td>${money(i.unitCostCents)}</td><td>${money(stockValue(i))}</td><td><span class="supply-status ${i.placeholder?'supply-status-expected':isLow(i)?'supply-status-low':''}">${i.placeholder?'Expected / not counted':i.quantity===0?'Out of stock':isLow(i)?'Low stock':'In stock'}</span>${i.categoryId?'<small>Standard category</small>':'<small>Location category</small>'}${!i.verified&&!i.placeholder?'<small>Balance unverified</small>':''}</td><td><div class="supply-row-actions">${button('Add stock','receive-item',i.id)}${button('Count / edit','count',i.id)}${button('Photos','photos',i.id)}</div></td></tr>`).join('')||'<tr><td colspan="6" class="empty">No supply categories recorded. Use Add supplies to create an expected supply.</td></tr>'}</tbody></table></div></section>`;
 }
 function breadcrumbs(){return `<div class="supply-breadcrumb">${button('All regions','home')}${regionId?`<span>/</span>${button(esc(region().name),'region',regionId)}`:''}${warehouseId?`<span>/</span><strong>${esc(warehouse().name)}</strong>`:''}</div>`}
 function ledgerRows(){return supplyHistoryRows(state,{regionId:ledgerRegion,warehouseId:ledgerWarehouse,search,deliveries:tab==='deliveries'})}
 function ledgerLocations(){return state.warehouses.filter(w=>!ledgerRegion||w.regionId===ledgerRegion)}
 function scopeName(r,w){return state.warehouses.find(x=>x.id===w)?.name||state.regions.find(x=>x.id===r)?.name||'All regions'}
 function scopeFile(r,w){return scopeName(r,w).replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').toLowerCase()||'all-regions'}
 function ledgerTable(){
  const list=ledgerRows(),deliveries=tab==='deliveries';
  return `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Source location</th><th>${deliveries?'Destination / recipient':'Movement'}</th><th>Items</th><th>Quantity</th><th>Recorded by</th><th></th></tr></thead><tbody>${list.map(m=>`<tr><td>${dateText(m.date)}</td><td><b>${esc(m.warehouseName)}</b><small>${esc(state.regions.find(r=>r.id===m.regionId)?.name||'')}</small></td><td><b>${esc(deliveries?(m.destinationName||m.property):m.kind)}</b>${deliveries?`<small>${esc(m.destinationType==='CCS location'?'CCS stock transfer':m.destinationType||'Property')} · ${esc(m.address)}</small>${m.recipient?`<small>Received by: ${esc(m.recipient)}</small>`:''}`:''}</td><td>${m.lines.length} item${m.lines.length===1?'':'s'}</td><td>${number(sum(m.lines,l=>l.quantity))}</td><td>${esc(m.actor)}</td><td>${button('View','movement',m.id)}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No matching records yet.</td></tr>'}</tbody></table></div>`;
 }
 function ledger(){
  return `<section class="card supply-card"><div class="card-head"><div><h2>${tab==='deliveries'?'Delivery history':'Stock activity'}</h2><p>${tab==='deliveries'?'Completed property deliveries, transfers, and handoffs, with origin, destination, recipient and quantities.':'Receipts and physical stock counts.'}</p></div>${tab==='deliveries'?button('Export delivery CSV ↓','export'):''}</div><div class="supply-filters"><input type="search" id="supply-search" value="${esc(search)}" placeholder="Search source, destination, item or person…" aria-label="Search history"><select id="supply-region-filter" aria-label="Filter by source region"><option value="">All regions</option>${state.regions.map(r=>`<option value="${esc(r.id)}" ${r.id===ledgerRegion?'selected':''}>${esc(r.name)}</option>`).join('')}</select><select id="supply-warehouse-filter" aria-label="Filter by source location"><option value="">All source locations</option>${ledgerLocations().map(w=>`<option value="${esc(w.id)}" ${w.id===ledgerWarehouse?'selected':''}>${esc(w.name)}${ledgerRegion?'':' · '+esc(state.regions.find(r=>r.id===w.regionId)?.name||'')}</option>`).join('')}</select></div><p class="supply-export-caption">History and CSV follow the source region, source location and search filters.</p><div id="supply-ledger">${ledgerTable()}</div></section>`;
 }
 function page(){
  if(!session&&workspaceLock)return `<section class="card supply-card"><div class="card-head"><div><h2>${workspaceUnlocked()?'Company supplies unavailable':'Unlock asset workspace'}</h2><p>${workspaceUnlocked()?'Retry loading supply inventory.':'One company password unlocks Overview, Devices and Supplies.'}</p></div><button class="primary" data-overview-unlock="true">${workspaceUnlocked()?'Retry inventory':'Unlock workspace'}</button></div></section>`;
  if(!session)return `<section class="card supply-card"><div class="card-head"><div><h2>Unlock company supplies</h2><p>Warehouse locations, delivery records and protected access information are shared privately.</p></div></div><form id="supply-unlock" class="stack supply-unlock"><label>Company password<input type="password" autocomplete="off" required placeholder="Enter company password"></label><button class="primary">Unlock supplies</button><div class="muted">Uses the existing Company Devices password. Locks after 15 minutes of inactivity or when you leave this tab.</div></form></section>`;
  if(regionId&&!region()){regionId='';warehouseId=''}if(warehouseId&&!warehouse())warehouseId='';if(ledgerWarehouse&&!ledgerLocations().some(w=>w.id===ledgerWarehouse))ledgerWarehouse='';
  return `<div class="supply-workspace">${metrics()}${sectionTabs()}${tab==='inventory'?breadcrumbs()+(warehouseId?warehouseView():regionId?locationCards():regionCards()):ledger()}</div>`;
 }
 function field(label,name,value='',extra=''){return `<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`}
 function area(label,name,value='',extra=''){return `<label>${label}<textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`}
 const actor=()=>field('Recorded by','actor','','required maxlength="120" placeholder="Full name"');
 const date=()=>field('Date','date',today(),'type="date" required');
 const note=(label='Notes (optional)',required=false)=>area(label,'note','',`maxlength="500" rows="2" ${required?'required':''}`);
 function form(title,action,body,submit,id=''){
  showSmall(title,`<form data-supply-dialog id="supply-form" class="stack" autocomplete="off" data-action="${action}" data-id="${esc(id)}" data-request="${crypto.randomUUID()}">${body}${action==='receive'?photoPickerMarkup(true):''}<div role="alert" class="supply-form-error"></div><div class="supply-actions"><button type="button" data-supply-cancel>Cancel</button><button type="submit" class="primary">${submit}</button></div></form>`);
 }
 function photosModal(item,initial=[]){
  if(!item)return;
  const current=session,w=state.warehouses.find(x=>x.id===item.warehouseId);
  showSmall('Supply photos',`<div data-supply-dialog class="stack"><h3>${esc(itemLabel(item))}</h3><p class="muted">${esc(w?.name||'')}</p>${photoPickerMarkup()}</div>`);
  mountPhotoPicker(small.querySelector('[data-asset-photo-picker]'),{client:photoClient(current,endpoint.replace('company-supplies','asset-photos'),'supply',item.id),initial,isCurrent:()=>current===session&&small.open});
 }
 function regionForm(){form('Add region','region',field('Region name','name','','required maxlength="100" placeholder="Region 6 (example)"'),'Add region')}
 async function warehouseForm(existing,selectedRegion){
  const current=session;
  let access='';if(existing?.access)try{access=await current.decrypt(existing.access,existing.id)}catch{toast('Access information could not be decrypted. Reopen supplies.');return}
  if(current!==session)return;
  const regions=state.regions.map(r=>`<option value="${esc(r.id)}" ${r.id===(existing?.regionId||selectedRegion)?'selected':''}>${esc(r.name)}</option>`).join('');
  form(existing?'Edit location':'Add location','warehouse',`<label>Region<select name="regionId" required>${regions}</select></label><label>Type<select name="kind"><option ${existing?.kind!=='Office'?'selected':''}>Warehouse</option><option ${existing?.kind==='Office'?'selected':''}>Office</option></select></label>${field('Name','name',existing?.name||'','required maxlength="120"')}${area('Address','address',existing?.address||'','rows="2" maxlength="500"')}${area('Phone numbers','phones',existing?.phones||'','rows="2" maxlength="300" placeholder="One per line, with contact name if needed"')}${area('Access information (encrypted)','access',access,'rows="3" maxlength="2000" placeholder="Access instructions, office hours, gate or lock details"')}`,existing?'Save location':'Add location',existing?.id||'');
 }
 function receiptCostHint(item){
  if(!item)return 'Set the expected unit price for the new category. If you add starting stock, this is its actual receipt price.';
  const last=state.movements.find(m=>m.kind==='Receipt'&&m.lines.some(l=>l.itemId===item.id));
  const lastCost=item.lastReceiptCostCents??last?.lines.find(l=>l.itemId===item.id)?.unitCostCents;
  const lastDate=item.lastReceiptDate||last?.date;
  if(lastCost!==undefined&&lastCost===item.unitCostCents)return 'Expected price from the last receipt'+(lastDate?' ('+dateText(lastDate)+')':'')+'. Edit if the price changed.';
  if(lastCost!==undefined)return 'Current estimate; last receipt '+money(lastCost)+(lastDate?' on '+dateText(lastDate):'')+'. Edit for this receipt if needed.';
  return 'Current item estimate; no prior receipt recorded. Edit for this receipt if needed.';
 }
 function updateReceiptTotal(form){
  const quantity=Number(form.querySelector('[name=quantity]').value),price=Number(form.querySelector('[name=receiptCost]').value);
  form.querySelector('#supply-receipt-total').textContent=Number.isFinite(quantity)&&Number.isFinite(price)&&quantity>=0&&price>=0?money(quantity*Math.round(price*100)):'—';
  const isNew=form.dataset.receiptMode==='new',hasReceipt=!isNew||quantity>0,details=form.querySelector('#supply-receipt-details');
  details.hidden=!hasReceipt;
  for(const field of details.querySelectorAll('input,textarea,select,button'))field.disabled=!hasReceipt;
  form.querySelector('#supply-receipt-total-note').textContent=hasReceipt?'This purchase price becomes the estimate for the next stock receipt.':'Creates an expected category without adding inventory or a receipt.';
  if(isNew)form.querySelector('button[type=submit]').textContent=hasReceipt?'Create category & add stock':'Create category';
  else form.querySelector('button[type=submit]').textContent='Add to '+form.dataset.locationType;
 }
 function receiveForm(w,item){
  const locationType=w.kind==='Office'?'office':'warehouse';
  const options=itemsFor(w.id).map(i=>`<option value="${esc(i.id)}">${esc(itemLabel(i))} — ${number(i.quantity)} on hand</option>`).join('');
  const locked=item?`<div class="supply-receipt-item"><span>Selected supply</span><strong>${esc(itemLabel(item))}</strong><small>${number(item.quantity)} on hand · ${esc(w.name)}</small></div><input type="hidden" name="itemId" value="${esc(item.id)}">`:`<p><b>${esc(w.name)}</b></p><label>Supply<select name="itemId" id="supply-item-select"><option value="">+ Create a new supply category</option>${options}</select></label><div id="supply-new-fields" class="stack">${field('Supply category name','name','','maxlength="120" placeholder="e.g. Trash can" required')}${field('Size / variant (optional)','variant','','maxlength="80" placeholder="e.g. Large"')}${field('Low stock threshold','lowStock','0','type="number" min="0" max="1000000" step="1" required')}<label>Add category to<select name="scope" required><option value="location">This ${locationType} only — ${esc(w.name)}</option><option value="all">All warehouses and offices (including future locations)</option></select></label><p class="muted">When you select all locations, any starting stock is added only here. Other locations receive zero-unit placeholders.</p></div>`;
  form(item?'Add stock':'Add supplies','receive',`${locked}<div class="supply-form-grid"><label><span id="supply-receipt-quantity-label">${item?'Quantity to add':'Starting quantity at this location'}</span><input type="number" name="quantity" value="${item?1:0}" min="${item?1:0}" max="1000000" step="1" required></label>${field('Expected unit cost ($) — editable','receiptCost',item?(item.unitCostCents/100).toFixed(2):'0.00','type="number" min="0" max="1000000" step="0.01" required')}</div><p id="supply-receipt-cost-hint" class="muted">${esc(receiptCostHint(item))}</p><div class="supply-receipt-total"><span>Receipt total</span><strong id="supply-receipt-total">${money(item?.unitCostCents||0)}</strong><small id="supply-receipt-total-note">This purchase price becomes the estimate for the next stock receipt.</small></div><div id="supply-receipt-details" class="stack"><div class="supply-form-grid">${date()}${actor()}</div>${note('Receipt notes (optional)')}</div>`,item?'Add to '+locationType:'Create category',w.id);
  const receiptForm=small.querySelector('#supply-form');receiptForm.dataset.receiptMode=item?'existing':'new';receiptForm.dataset.locationType=locationType;
  const current=session;receiptForm.photoPicker=mountPhotoPicker(receiptForm.querySelector('[data-asset-photo-picker]'),{isCurrent:()=>current===session&&small.open});
  if(item)receiptForm.dataset.lockedItem=item.id;
  updateReceiptTotal(receiptForm);
 }
 function syncReceiptSelection(form){
  const id=form.querySelector('#supply-item-select').value,item=state.items.find(i=>i.id===id),newFields=form.querySelector('#supply-new-fields');
  newFields.hidden=!!item;for(const input of newFields.querySelectorAll('input,select,textarea,button'))input.disabled=!!item;
  form.dataset.receiptMode=item?'existing':'new';
  const qty=form.querySelector('[name=quantity]');qty.min=item?'1':'0';qty.value=item?'1':'0';
  form.querySelector('#supply-receipt-quantity-label').textContent=item?'Quantity to add':'Starting quantity at this location';
  form.querySelector('[name=receiptCost]').value=item?(item.unitCostCents/100).toFixed(2):'0.00';
  form.querySelector('#supply-receipt-cost-hint').textContent=receiptCostHint(item);
  updateReceiptTotal(form);
 }
 function countForm(i){
  form('Stock count / item settings','count',`<p><b>${esc(itemLabel(i))}</b> · ${number(i.quantity)} currently recorded</p>${field('Physical quantity on hand','quantity',i.quantity,'type="number" min="0" max="1000000" step="1" required')}<div class="supply-form-grid">${field('Expected unit cost ($)','cost',(i.unitCostCents/100).toFixed(2),'type="number" min="0" max="1000000" step="0.01" required')}${field('Low stock threshold','lowStock',i.lowStock,'type="number" min="0" max="1000000" step="1" required')}</div>${date()}${actor()}${note('Reason / verification notes',true)}`,'Save stock count',i.id);
 }
 function deliverForm(w){
  const items=itemsFor(w.id),available=items.some(i=>i.quantity>0);
  const destinations=state.regions.map(r=>{
   const locations=state.warehouses.filter(location=>location.regionId===r.id&&location.id!==w.id);
   return locations.length?`<optgroup label="${esc(r.name)}">${locations.map(location=>`<option value="${esc(location.id)}">${esc(location.name)} · ${esc(location.kind)}</option>`).join('')}</optgroup>`:'';
  }).join('');
  form('Record delivery','deliver',`<div class="supply-info"><span>Taking supplies from</span><strong>${esc(w.name)}</strong>${w.address?`<small>${esc(w.address)}</small>`:''}</div><label>Destination type<select id="supply-destination-type" name="destinationType" required><option value="Property">Property / community</option><option value="CCS location" ${destinations?'':'disabled'}>CCS warehouse or office (stock transfer)</option><option value="Person / other">Employee, person, or other recipient</option></select></label><div id="supply-manual-destination"><label><span id="supply-destination-name-label">Property / community name</span><input name="destinationName" required maxlength="180" placeholder="Enter destination name"></label></div><div id="supply-internal-destination" hidden><label>Receiving CCS location<select name="destinationWarehouseId" id="supply-destination-warehouse" disabled><option value="">Choose a warehouse or office</option>${destinations}</select></label></div>${area('Delivery address / handoff location','address','','required maxlength="500" rows="2" placeholder="Where are the supplies going?"')}<div class="supply-form-grid">${field('Receiving person / contact (optional)','recipient','','maxlength="120" placeholder="Person receiving the supplies"')}${field('Contact phone (optional)','contactPhone','','maxlength="100" placeholder="Receiving contact phone"')}</div><div class="supply-form-grid">${date()}${field('Delivered by','actor','','required maxlength="120" placeholder="Full name"')}</div><div><h3>Supplies delivered</h3>${available?'':'<div class="supply-delivery-warning">No available inventory at this location. You can review delivery destinations now; use Add supplies before recording a completed delivery.</div>'}<div class="supply-delivery-lines">${items.map(i=>`<label class="supply-delivery-line"><span><b>${esc(itemLabel(i))}</b><small>${number(i.quantity)} available${i.placeholder?' · expected':!i.verified?' · unverified':''}</small></span><input aria-label="Quantity of ${esc(itemLabel(i))}" data-supply-quantity="${esc(i.id)}" type="number" value="0" min="0" max="${i.quantity}" step="1" ${i.quantity>0?'':'disabled'}></label>`).join('')||'<div class="empty">No supply categories at this location.</div>'}</div><strong id="supply-delivery-total">0 units selected</strong></div>${note('Delivery notes (optional)')}<p id="supply-delivery-effect" class="muted">Recording a completed delivery deducts the selected quantities from this location and creates a permanent delivery record.</p>`,'Record delivery',w.id);
  if(!available)small.querySelector('#supply-form button[type=submit]').disabled=true;
 }
 function syncDeliveryDestination(form,changed){
  const type=form.querySelector('#supply-destination-type').value,internal=type==='CCS location';
  const dest=form.querySelector('#supply-destination-warehouse'),manual=form.querySelector('[name=destinationName]'),address=form.querySelector('[name=address]');
  form.querySelector('#supply-manual-destination').hidden=internal;manual.disabled=internal;manual.required=!internal;
  form.querySelector('#supply-internal-destination').hidden=!internal;dest.disabled=!internal;dest.required=internal;
  form.querySelector('#supply-destination-name-label').textContent=type==='Person / other'?'Person or organization name':'Property / community name';
  if(internal){
   if(changed==='type'||changed==='location')address.value=state.warehouses.find(w=>w.id===dest.value)?.address||'';
  }else if(changed==='type'&&form.dataset.previousDestination==='CCS location'){
   address.value='';
  }
  form.dataset.previousDestination=type;
  form.querySelector('#supply-delivery-effect').textContent=internal?'Recording this completed transfer deducts supplies here and adds the same quantities to the receiving CCS location.':'Recording a completed delivery deducts the selected quantities from this location and creates a permanent delivery record.';
 }
 function movementDetails(m){
  showSmall(m.kind==='Delivery'?'Delivery details':'Stock activity details',`<div data-supply-dialog class="stack"><div class="supply-info-grid"><div class="supply-info"><span>Source location</span><strong>${esc(m.warehouseName)}</strong></div><div class="supply-info"><span>Date</span><strong>${dateText(m.date)}</strong></div><div class="supply-info"><span>Recorded by</span><strong>${esc(m.actor)}</strong></div>${m.kind==='Delivery'?`<div class="supply-info"><span>Destination type</span><strong>${esc(m.destinationType==='CCS location'?'CCS stock transfer':m.destinationType||'Property')}</strong></div><div class="supply-info"><span>Destination</span><strong>${esc(m.destinationName||m.property)}</strong></div><div class="supply-info"><span>Delivery address / handoff</span><strong>${esc(m.address)}</strong></div><div class="supply-info"><span>Receiving person</span><strong>${esc(m.recipient||'Not recorded')}</strong></div><div class="supply-info"><span>Contact phone</span><strong>${esc(m.contactPhone||'Not recorded')}</strong></div>`:''}</div><div class="table-wrap"><table><thead><tr><th>Supply</th><th>Quantity</th><th>Unit cost</th><th>Line value</th></tr></thead><tbody>${m.lines.map(l=>`<tr><td>${esc(itemLabel(l))}</td><td>${number(l.quantity)}${l.previousQuantity!==undefined?`<small>${number(l.previousQuantity)} → ${number(l.newQuantity)}</small>`:''}</td><td>${money(l.unitCostCents)}</td><td>${money(lineValue(l))}</td></tr>`).join('')}</tbody></table></div>${m.kind==='Receipt'?`<div class="supply-receipt-total"><span>Receipt total</span><strong>${money(sum(m.lines,lineValue))}</strong></div>`:''}${m.note?`<div class="supply-info"><span>Notes</span><strong>${esc(m.note)}</strong></div>`:''}<button type="button" data-supply-cancel>Close</button></div>`);
 }
 function downloadCsv(csv,name){
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
  const a=document.createElement('a');a.href=url;a.download=name+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function exportLedger(){
  const list=ledgerRows();
  downloadCsv(supplyDeliveryCsv(list,state.regions),'CCS-supply-deliveries-'+scopeFile(ledgerRegion,ledgerWarehouse)+'-'+today());
  toast('Exported '+list.length+' matching deliveries.');
 }
 function exportInventory(){
  const scope={regionId,warehouseId},rows=supplyInventoryRows(state,scope);
  downloadCsv(supplyInventoryCsv(state,scope),'CCS-supply-inventory-'+scopeFile(regionId,warehouseId)+'-'+today());
  toast('Exported '+rows.length+' inventory line items.');
 }
 async function refreshSupplies(){const current=session;const next=await request(current);if(current===session){assign(next);render();toast('Supplies refreshed.')} }
 function updateLedger(){const element=content.querySelector('#supply-ledger');if(element)element.innerHTML=ledgerTable()}
 content.addEventListener('submit',async e=>{
  if(e.target.id!=='supply-unlock')return;e.preventDefault();e.stopPropagation();
  const f=e.target,input=f.querySelector('input'),submit=f.querySelector('button'),attempt=++generation;submit.disabled=true;
  try{const credentials=await supplyAccess(input.value),next=await request(credentials);if(attempt===generation){session=credentials;assign(next);resetTimer();render()}}
  catch(err){if(attempt===generation)toast(err.message)}
  finally{submit.disabled=false;input.value=''}
 });
 content.addEventListener('input',e=>{if(!session)return;if(e.target.id==='supply-search'){resetTimer();search=e.target.value;updateLedger()}});
 content.addEventListener('change',e=>{if(!session)return;if(e.target.id==='supply-region-filter'){resetTimer();ledgerRegion=e.target.value;ledgerWarehouse='';render()}else if(e.target.id==='supply-warehouse-filter'){resetTimer();ledgerWarehouse=e.target.value;updateLedger()}});
 content.addEventListener('click',async e=>{
  if(!session)return;
  const b=e.target.closest('[data-supply-action]');if(!b)return;resetTimer();
  const action=b.dataset.supplyAction,id=b.dataset.supplyId;
  try{
   if(action==='lock'){if(workspaceLock)workspaceLock();else{lock();render()}}
   else if(action==='tab'){tab=id;search='';ledgerRegion=id==='inventory'?'':regionId;ledgerWarehouse=id==='inventory'?'':warehouseId;render()}
   else if(action==='home'){regionId='';warehouseId='';render()}
   else if(action==='region'){regionId=id;warehouseId='';render()}
   else if(action==='warehouse'){warehouseId=id;regionId=warehouse().regionId;render()}
   else if(action==='refresh'){b.disabled=true;try{await refreshSupplies()}finally{b.disabled=false}}
   else if(action==='region-new')regionForm();
   else if(action==='warehouse-new')await warehouseForm(null,id);
   else if(action==='warehouse-edit')await warehouseForm(state.warehouses.find(w=>w.id===id));
   else if(action==='receive')receiveForm(state.warehouses.find(w=>w.id===id));
   else if(action==='receive-item'){const i=state.items.find(i=>i.id===id);receiveForm(state.warehouses.find(w=>w.id===i.warehouseId),i)}
   else if(action==='photos')photosModal(state.items.find(i=>i.id===id));
   else if(action==='count')countForm(state.items.find(i=>i.id===id));
   else if(action==='deliver')deliverForm(state.warehouses.find(w=>w.id===id));
   else if(action==='movement')movementDetails(state.movements.find(m=>m.id===id));
   else if(action==='export')exportLedger();
   else if(action==='export-inventory')exportInventory();
   else if(action==='reveal-access'){
    const text=content.querySelector('#supply-access-text'),current=session;
    if(b.textContent==='Hide access info'){text.textContent='Protected · hidden';b.textContent='Reveal access info'}
    else{const value=await current.decrypt(warehouse().access,id);if(session===current&&text.isConnected){text.textContent=value;b.textContent='Hide access info'}}
   }
  }catch(err){toast(err.message)}
 });
 small.addEventListener('click',e=>{if(e.target.closest('[data-supply-cancel]')){e.stopPropagation();small.close()}});
 small.addEventListener('close',()=>{if(!small.open&&small.querySelector('[data-supply-dialog]'))small.replaceChildren()});
 small.addEventListener('input',e=>{
  if(!session||!e.target.closest('[data-supply-dialog]'))return;resetTimer();
  if(e.target.closest('form')?.dataset.action==='receive'&&['quantity','receiptCost'].includes(e.target.name))updateReceiptTotal(e.target.closest('form'));
  if(e.target.hasAttribute('data-supply-quantity')){const all=[...small.querySelectorAll('[data-supply-quantity]')];small.querySelector('#supply-delivery-total').textContent=number(sum(all,x=>Number(x.value)||0))+' units selected'}
 });
 small.addEventListener('change',e=>{if(e.target.id==='supply-item-select')syncReceiptSelection(e.target.closest('form'));if(e.target.id==='supply-destination-type'||e.target.id==='supply-destination-warehouse')syncDeliveryDestination(e.target.closest('form'),e.target.id==='supply-destination-type'?'type':'location')});
 small.addEventListener('submit',async e=>{
  const f=e.target;if(f.id!=='supply-form')return;e.preventDefault();e.stopPropagation();if(!session||f.inert)return;resetTimer();
  const current=session,v=Object.fromEntries(new FormData(f)),action=f.dataset.action,id=f.dataset.id,requestId=f.dataset.request,err=f.querySelector('[role=alert]');
  if(f.photoPicker?.busy()){err.textContent='Wait for photos to finish preparing.';return}
  const pendingPhotos=f.photoPicker?.pending()||[];
  f.inert=true;err.textContent='';
  try{
   let op={requestId,action,...v};
   if(action==='warehouse'){op.warehouseId=id||undefined;op.access=await current.encrypt(v.access,id||requestId)}
   if(action==='receive'){op.warehouseId=id;op.itemId=f.dataset.lockedItem||v.itemId;op.quantity=Number(v.quantity);op.receiptUnitCostCents=Math.round(Number(v.receiptCost)*100);op.lowStock=Number(v.lowStock||0);if(!op.itemId){op.action='category';op.scope=v.scope;op.initialQuantity=op.quantity;op.unitCostCents=op.receiptUnitCostCents}}
   if(action==='count'){const i=state.items.find(i=>i.id===id);op.warehouseId=i.warehouseId;op.itemId=id;op.quantity=Number(v.quantity);op.unitCostCents=Math.round(Number(v.cost)*100);op.lowStock=Number(v.lowStock)}
   if(action==='deliver'){op.warehouseId=id;op.lines=[...f.querySelectorAll('[data-supply-quantity]')].map(x=>({itemId:x.dataset.supplyQuantity,quantity:Number(x.value)})).filter(x=>x.quantity>0)}
   if(current!==session)return;
   const next=await request(current,op);if(current!==session)return;assign(next);
   if(action==='warehouse'){regionId=v.regionId;warehouseId=id||requestId;tab='inventory'}
   if(action==='region'){regionId=requestId;warehouseId='';tab='inventory'}
   const photoNorm=x=>lower(x).trim().replace(/\s+/g,' ');
   const photoItem=action==='receive'?(op.itemId?state.items.find(i=>i.id===op.itemId):state.items.find(i=>i.warehouseId===id&&photoNorm(i.name)===photoNorm(v.name)&&photoNorm(i.variant)===photoNorm(v.variant))):null;
   const photoResult=photoItem?await savePhotoQueue(photoClient(current,endpoint.replace('company-supplies','asset-photos'),'supply',photoItem.id),pendingPhotos,()=>current===session):{saved:0,failed:pendingPhotos};
   if(current!==session)return;
   if(small.open&&f.isConnected)small.close();render();
   if(photoResult.failed.length){if(photoItem)photosModal(photoItem,photoResult.failed);toast('Supply saved · '+photoResult.failed.length+' photo(s) not saved; '+(photoItem?'retry in Photos.':'reopen the item and upload again.'));return}

   toast((op.action==='category'?(v.scope==='all'?'Standard category added to all locations':'Supply category added to this location')+(op.initialQuantity>0?' and starting stock recorded.':'.'):action==='deliver'?(v.destinationType==='CCS location'?'Stock transferred and delivery recorded.':'Delivery recorded. Location stock updated.'):action==='receive'?'Supplies added to location.':action==='count'?'Physical stock count saved.':'Location directory updated.')+(photoResult.saved?' · '+photoResult.saved+' photo(s) saved':''));
  }catch(error){
   if(current!==session)return;
   if(error.status===409){err.textContent=error.message+' Close this form, refresh supplies, then reopen it.'}
   else err.textContent=error.message;
  }finally{f.inert=false}
 });
 return {page,lock,connect,snapshot,closeDetails};
}
