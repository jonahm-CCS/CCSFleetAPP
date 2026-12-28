import {deviceValueSummary,phoneMissingImei} from './device-valuation.js?v=3';
import {supplySummary} from './company-supplies.js?v=7';

// Only aggregate counts and values leave the authenticated read workflows.
// Device credentials and warehouse access notes are never kept in dashboard state.
export function deviceOverview(records){
 const count=fn=>records.filter(fn).length;
 const assigned=d=>Boolean(String(d.fields?.['Assigned User']||'').trim());
 return {
  ...deviceValueSummary(records),total:records.length,active:count(d=>d.status==='Active'),inactive:count(d=>d.status==='Inactive'),
  unknown:count(d=>!['Active','Inactive'].includes(d.status)),phones:count(d=>d.fields?.['What Type of Tech?']==='Phone'),
  computers:count(d=>d.fields?.['What Type of Tech?']==='Computer'),typeMissing:count(d=>!d.fields?.['What Type of Tech?']),
  phonesMissingImei:count(phoneMissingImei),unassigned:count(d=>!assigned(d)),activeUnassigned:count(d=>d.status==='Active'&&!assigned(d))
 };
}
export function suppliesOverview(state){
 const summary=supplySummary(state),deliveries=state.movements.filter(m=>m.kind==='Delivery');
 return {...summary,regions:state.regions.length,deliveries:deliveries.length,
  externalDeliveries:deliveries.filter(m=>!m.destinationWarehouseId).length,
  transfers:deliveries.filter(m=>m.destinationWarehouseId).length,
  byRegion:state.regions.map(r=>({name:r.name,...supplySummary(state,state.warehouses.filter(w=>w.regionId===r.id))}))
 };
}

// Permission boundaries remain separate; one failed registry must not imply zero assets.
export async function loadOverviewSummaries({loadDevices,loadSupplies}){
 const [devices,supplies]=await Promise.allSettled([
  Promise.resolve().then(loadDevices).then(deviceOverview),
  Promise.resolve().then(loadSupplies).then(suppliesOverview)
 ]);
 return {devices:devices.status==='fulfilled'?devices.value:null,supplies:supplies.status==='fulfilled'?supplies.value:null,loadedAt:new Date().toISOString()};
}
const fmtNumber=n=>Number(n).toLocaleString('en-US');
const cash=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(cents/100);
// Aggregate only loaded inventories. Fleet amounts are dollars; private modules use cents.
export function totalAssetSummary(fleetValues,snapshot){
 const fleetPriced=fleetValues.filter(v=>typeof v.amount==='number'&&Number.isFinite(v.amount)&&v.amount>=0);
 const fleet={count:fleetValues.length,priced:fleetPriced.length,unpriced:fleetValues.length-fleetPriced.length,estimated:fleetPriced.filter(v=>v.estimated).length,valueCents:fleetPriced.reduce((sum,v)=>sum+Math.round(v.amount*100),0)};
 const devices=snapshot?.devices??null,supplies=snapshot?.supplies??null;
 return {fleet,devices,supplies,complete:!!devices&&!!supplies,
  valueCents:fleet.valueCents+(devices?.valueCents??0)+(supplies?.value??0),
  count:fleet.count+(devices?.total??0)+(supplies?.units??0),
  pricedAssets:fleet.priced+(devices?.priced??0),
  unpricedAssets:fleet.unpriced+(devices?.unpriced??0),
  loadedModules:1+Number(!!devices)+Number(!!supplies)};
}
export function totalAssetCards(fleetValues,snapshot){
 const a=totalAssetSummary(fleetValues,snapshot),{fleet:f,devices:d,supplies:s}=a;
 const status=snapshot?'Unavailable':'Locked';
 const detail=(name,value,note,attrs)=>`<button class="asset-value-component" ${attrs}><span>${name} ↗</span><strong>${value}</strong><small>${note}</small></button>`;
 const missing=[!d?'devices':'',!s?'supplies':''].filter(Boolean).join(' and ');
 const coverage=a.complete?'All 3 inventories loaded':`Partial · ${missing} ${snapshot?'unavailable':'locked'}`;
 return `<section class="asset-total-overview" aria-label="Company-wide asset totals">
 <div class="asset-total-headline"><div><span class="asset-total-label">${a.complete?'Total known asset value':'Known asset value · partial'}</span><strong class="asset-total-money">${cash(a.valueCents)}</strong><p>${coverage} · excludes unpriced assets and uncounted supplies</p></div>
 <div class="asset-total-count"><span class="asset-total-label">${a.complete?'Tracked assets &amp; stock':'Loaded assets &amp; stock'}</span><strong>${fmtNumber(a.count)}</strong><p>Fleet records + device records + recorded supply units</p></div>
 ${!a.complete?`<button class="primary" data-overview-unlock="true">${snapshot?'Refresh inventory':'Unlock full asset total'}</button>`:''}</div>
 <div class="asset-value-breakdown">
 ${detail('Fleet value',f.priced||!f.count?cash(f.valueCents):'Not priced',`${fmtNumber(f.count)} vehicles &amp; trailers · ${fmtNumber(f.estimated)} estimated${f.unpriced?' · '+fmtNumber(f.unpriced)+' unpriced':''}`,'data-gap="all" data-gap-area="*"')}
 ${detail('Device value',d?(d.priced||!d.total?cash(d.valueCents):'Not priced'):status,d?`${fmtNumber(d.priced)} of ${fmtNumber(d.total)} records priced · ${fmtNumber(d.unpriced)} unpriced`:'Private inventory','data-nav="devices"')}
 ${detail('Supply inventory value',s?cash(s.value):status,s?`${fmtNumber(s.units)} recorded units · ${fmtNumber(s.expected)} expected / not counted`:'Private inventory','data-nav="supplies"')}
 </div><p class="asset-total-note">Combined recorded costs and estimates, not a market appraisal. Drivers and delivery history are not assets; disposed fleet records are excluded. Device counts include inactive records and may include multi-unit records.</p></section>`;
}

function cells(rows){return rows.map(([label,n,tone=''])=>`<div class="asset-detail-cell ${tone}"><span>${label}</span><strong>${n}</strong></div>`).join('')}
export function protectedAssetCards(snapshot,esc){
 const d=snapshot?.devices,s=snapshot?.supplies;
 const unavailable=name=>`<div class="asset-protected-empty"><strong>${snapshot?'Unavailable':'Locked'}</strong><p>${snapshot?'Could not load '+name+' totals. Use Refresh inventory to retry.':'Unlock the asset workspace once to view current totals.'}</p></div>`;
 return `<section class="card asset-secure-panel"><div class="card-head"><div><h2>Devices &amp; supplies</h2><p>${snapshot?'Inventory snapshot as of '+esc(new Date(snapshot.loadedAt).toLocaleString())+' · private summaries only':'Protected company inventory'}</p></div><div class="actions"><button class="primary" data-overview-unlock="true">${snapshot?'Refresh inventory':'Unlock workspace'}</button>${snapshot?'<button data-overview-lock="true">Lock workspace</button>':''}</div></div>
 <div class="asset-private-grid"><section class="asset-detail"><div class="asset-detail-heading"><div><h3>Company devices</h3><p>Phones, computers and other technology</p></div><button data-nav="devices">Open registry ↗</button></div>
 ${d?`<div class="asset-detail-grid">${cells([['All devices',fmtNumber(d.total)],['Active',fmtNumber(d.active),'asset-positive'],['Inactive',fmtNumber(d.inactive)],['Unknown status',fmtNumber(d.unknown),d.unknown?'asset-warning':''],['Phones',fmtNumber(d.phones)],['Phones missing IMEI',fmtNumber(d.phonesMissingImei),d.phonesMissingImei?'asset-warning':''],['Computers',fmtNumber(d.computers)],['Type missing',fmtNumber(d.typeMissing),d.typeMissing?'asset-warning':''],['No assigned user',fmtNumber(d.unassigned)],['Active &amp; unassigned',fmtNumber(d.activeUnassigned),d.activeUnassigned?'asset-warning':''],['Estimated device value',d.priced?cash(d.valueCents):'Not priced'],['Priced records',fmtNumber(d.priced)],['Unpriced records',fmtNumber(d.unpriced),d.unpriced?'asset-warning':'']])}</div>`:unavailable('device')}</section>
 <section class="asset-detail"><div class="asset-detail-heading"><div><h3>Company supplies</h3><p>Warehouses, stock and deliveries</p></div><button data-nav="supplies">Open supplies ↗</button></div>
 ${s?`<div class="asset-detail-grid">${cells([['Regions',fmtNumber(s.regions)],['Warehouses',fmtNumber(s.warehouses)],['Office locations',fmtNumber(s.locations-s.warehouses)],['Recorded units',fmtNumber(s.units)],['Inventory value',cash(s.value)],['Low / out of stock',fmtNumber(s.low),s.low?'asset-warning':''],['Expected / not counted',fmtNumber(s.expected),s.expected?'asset-warning':''],['Unverified balances',fmtNumber(s.unverified),s.unverified?'asset-warning':''],['Recorded deliveries',fmtNumber(s.deliveries)],['External deliveries',fmtNumber(s.externalDeliveries)],['CCS transfers',fmtNumber(s.transfers)]])}</div>`:unavailable('supply')}</section></div>
 ${s?`<div class="asset-region-breakdown"><h3>Supply inventory by region</h3><div class="table-wrap"><table><thead><tr><th>Region</th><th>Warehouses</th><th>Offices</th><th>Units</th><th>Recorded value</th><th>Expected / not counted</th><th>Low / out</th></tr></thead><tbody>${s.byRegion.map(r=>`<tr><td><b>${esc(r.name)}</b></td><td>${fmtNumber(r.warehouses)}</td><td>${fmtNumber(r.locations-r.warehouses)}</td><td>${fmtNumber(r.units)}</td><td>${cash(r.value)}</td><td>${fmtNumber(r.expected)}</td><td>${fmtNumber(r.low)}</td></tr>`).join('')||'<tr><td colspan="7">No regions recorded.</td></tr>'}</tbody></table></div><p class="overview-footnote">Stock values reflect recorded costs. Expected placeholders are not confirmed stock counts.</p></div>`:''}</section>`;
}
