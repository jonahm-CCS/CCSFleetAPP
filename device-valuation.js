// Dated comparable retail offers, not purchase prices or certified appraisals.
// No employee details, device IDs, account information or serial numbers are sent to retailers.
export const valueKeys = ['Device Model','Estimated Value (USD)','Price Source','Price Checked','Price Basis'];
const [MODEL,VALUE,SOURCE,DATE,BASIS]=valueKeys;
const catalog=[
 {model:'Lenovo IdeaPad 3i Chromebook 15.6 FHD',price:299.99,source:'https://trackpin.co/p/B0BSJ46KY9',date:'2026-12-26',basis:'Amazon price tracker · N4500 / 8 GB / 64 GB · new comparable, configuration unverified',aliases:['lenovo ideapad 3i 15.6 fhd chromebook','lenovo ideapad 3i chromebook 15.6 fhd']},
 {model:'Apple MacBook Neo',price:629,source:'https://www.macprices.net/2026/12/28/macbook-neo-holds-at-629-with-the-512gb-model-80-off-at-amazon/',date:'2026-12-28',basis:'Amazon advertised price via MacPrices · 256 GB base configuration · new comparable',aliases:['macbook neo','apple macbook neo']},
 {model:'Lenovo Yoga 7i 2022 16-inch 2.5K touchscreen',price:449.99,source:'https://www.ebay.com/itm/840244531804',date:'2026-12-28',basis:'eBay refurbished comparable · 12th-gen i7 / 16 GB / 512 GB · actual configuration unverified',aliases:['lenovo 2022 yoga 7i 2-in-1 16 2.5k touch screen','lenovo yoga 7i 2022 16-inch 2.5k touchscreen']}
];
const normalize=s=>String(s??'').toLowerCase().replace(/["“”″]/g,'').replace(/\s+/g,' ').trim();
export function comparable(model){
 const input=normalize(model), bundle=input.match(/\s+x(\d+)$/);
 const key=bundle?input.slice(0,bundle.index):input;
 const item=catalog.find(c=>c.aliases.includes(key));
 if(!item)return null;
 const qty=bundle?Number(bundle[1]):1;
 if(!Number.isSafeInteger(qty)||qty<1||qty>100)return null;
 return {[MODEL]:item.model,[VALUE]:(Math.round(item.price*100)*qty/100).toFixed(2),[SOURCE]:item.source,[DATE]:item.date,[BASIS]:item.basis+(qty>1?' · '+qty+' units in record':'')};
}
export function valuation(fields={}){
 // A saved blank value intentionally clears a previously suggested estimate.
 if(Object.prototype.hasOwnProperty.call(fields,VALUE))return Object.fromEntries(valueKeys.map(k=>[k,fields[k]??'']));
 const model=fields[MODEL]||(fields['What Type of Tech?']==='Computer'?fields['Device ID #']:'');
 return comparable(model)||{[MODEL]:fields[MODEL]||'',[VALUE]:'',[SOURCE]:'',[DATE]:'',[BASIS]:''};
}
export function deviceValueCents(fields){
 const raw=valuation(fields)[VALUE];
 if(raw===''||raw===null||raw===undefined||!/^\d+(?:\.\d{1,2})?$/.test(String(raw)))return null;
 const cents=Math.round(Number(raw)*100);
 return Number.isSafeInteger(cents)&&cents<=100000000?cents:null;
}
export function deviceValueSummary(records){
 const values=records.map(d=>deviceValueCents(d.fields)).filter(v=>v!==null);
 return {priced:values.length,unpriced:records.length-values.length,valueCents:values.reduce((a,b)=>a+b,0)};
}
export const valueMoney=cents=>cents===null?'Unpriced':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export function retailerUrl(model,retailer='amazon'){
 const query=String(model||'').trim();
 if(!query)return '';
 return retailer==='amazon'?'https://www.amazon.com/s?k='+encodeURIComponent(query):'https://www.google.com/search?tbm=shop&q='+encodeURIComponent(query);
}
export function safePriceUrl(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}
}
