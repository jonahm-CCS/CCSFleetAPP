// Searchable pickers keep the original select as the source of submitted values.
export const searchKey=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const matchesOption=(text,query)=>searchKey(text).includes(searchKey(query));
const enhanced=new WeakMap();let sequence=0;
function enhance(select){
 if(enhanced.has(select)||select.multiple)return;
 const wrap=document.createElement('div');wrap.className='search-picker';select.before(wrap);wrap.append(select);select.classList.add('search-picker-native');select.tabIndex=-1;
 const control=document.createElement('div');control.className='search-picker-control';
 // A text combobox avoids the browser's ambiguous search-field clear icon.
 const input=document.createElement('input');input.type='text';input.className='search-picker-input';input.autocomplete='off';input.spellcheck=false;input.placeholder='Select or type to search…';input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');input.setAttribute('aria-haspopup','listbox');
 const caption=select.getAttribute('aria-label')||select.closest('label')?.firstChild?.textContent?.trim()||'Select an option';input.setAttribute('aria-label',caption+' — select or type to search');
 const list=document.createElement('div');list.id='picker-options-'+(++sequence);list.className='search-picker-options';list.setAttribute('role','listbox');list.hidden=true;input.setAttribute('aria-controls',list.id);
 const toggle=document.createElement('button');toggle.type='button';toggle.className='search-picker-toggle';toggle.tabIndex=-1;toggle.setAttribute('aria-controls',list.id);toggle.setAttribute('aria-haspopup','listbox');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Show options for '+caption);toggle.title='Show options'; 
 const chevron=document.createElement('span');chevron.className='search-picker-chevron';chevron.setAttribute('aria-hidden','true');toggle.append(chevron);control.append(input,toggle);
 const status=document.createElement('small');status.className='search-picker-status';status.setAttribute('role','status');status.hidden=true;
 wrap.append(control,list,status);let open=false,items=[],active=-1,blurTimer;
 const selectedText=()=>select.selectedOptions[0]?.textContent||'';
 function expanded(value){open=value;wrap.classList.toggle('search-picker-open',value);input.setAttribute('aria-expanded',String(value));toggle.setAttribute('aria-expanded',String(value));toggle.setAttribute('aria-label',(value?'Hide':'Show')+' options for '+caption);toggle.title=value?'Hide options':'Show options';}
 function sync(){if(!open)input.value=selectedText();input.disabled=select.disabled;toggle.disabled=select.disabled;input.required=select.required;input.setAttribute('aria-required',String(select.required));if(select.disabled&&open)close();}
 function close(){expanded(false);list.hidden=true;status.hidden=true;input.removeAttribute('aria-activedescendant');input.value=selectedText();}
 function highlight(){[...list.children].forEach((el,i)=>el.classList.toggle('highlighted',i===active));if(items[active]){input.setAttribute('aria-activedescendant',list.children[active].id);list.children[active].scrollIntoView({block:'nearest'});}else input.removeAttribute('aria-activedescendant');}
 function choose(option){if(select.disabled)return;select.value=option.value;input.setCustomValidity('');close();select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));}
 function show(query=''){
  if(select.disabled)return;
  clearTimeout(blurTimer);expanded(true);list.hidden=false;status.hidden=false;list.replaceChildren();active=-1;input.removeAttribute('aria-activedescendant');
  items=[...select.options].filter(o=>!o.disabled&&!o.parentElement?.disabled&&matchesOption(o.textContent,query));
  for(const [i,option] of items.entries()){const item=document.createElement('div');item.id=list.id+'-'+i;item.className='search-picker-option';item.setAttribute('role','option');item.setAttribute('aria-selected',String(option.selected));item.textContent=option.textContent;item.addEventListener('mousedown',e=>e.preventDefault());item.addEventListener('click',()=>choose(option));list.append(item);}
  status.textContent=items.length?`${items.length} options · click or use arrow keys to choose`:'No matching options. Try another search.';
 }
 input.addEventListener('focus',()=>{clearTimeout(blurTimer);sync();show();input.select();});
 input.addEventListener('click',()=>{if(!open)show()});
 input.addEventListener('input',()=>{input.setCustomValidity('');show(input.value);});
 input.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!open)show();active=items.length?(active===-1?(e.key==='ArrowDown'?0:items.length-1):(active+(e.key==='ArrowDown'?1:-1)+items.length)%items.length):-1;highlight();}
  else if(e.key==='Enter'&&open){e.preventDefault();if(active>=0)choose(items[active]);else if(items.length===1)choose(items[0]);}
  else if(e.key==='Escape'){e.preventDefault();close();}
 });
 input.addEventListener('blur',()=>{blurTimer=setTimeout(close,150)});
 toggle.addEventListener('mousedown',e=>{e.preventDefault();clearTimeout(blurTimer)});
 toggle.addEventListener('click',()=>{
  clearTimeout(blurTimer);if(select.disabled)return;
  if(open){close();return}
  if(document.activeElement!==input)input.focus();
  if(!open)show();
  input.select();
 });
 select.addEventListener('change',()=>{close();sync();});
 select.addEventListener('invalid',e=>{e.preventDefault();input.focus();input.setCustomValidity('Choose an option from the dropdown.');input.reportValidity();});
 // An uncommitted query must never be submitted as a new value.
 select.form?.addEventListener('submit',close);
 wrap.addEventListener('pointerenter',sync);
 enhanced.set(select,{sync});sync();
}
function enhanceAll(){document.querySelectorAll('select').forEach(enhance);}
if(typeof document!=='undefined'){
 enhanceAll();new MutationObserver(records=>{
  let changedChildren=false;const changedSelects=new Set();
  for(const record of records){
   if(record.type==='childList')changedChildren=true;
   const select=record.target.nodeType===1?record.target.closest('select'):null;if(select)changedSelects.add(select);
  }
  if(changedChildren)enhanceAll();
  for(const select of changedSelects)enhanced.get(select)?.sync();
 }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','required','selected']});
 // Existing bulk actions may change select.value without firing change.
 document.addEventListener('click',()=>setTimeout(()=>{document.querySelectorAll('.search-picker').forEach(w=>{const input=w.querySelector('.search-picker-input'),select=w.querySelector('select');if(input&&document.activeElement!==input)enhanced.get(select)?.sync();});},0));
}
