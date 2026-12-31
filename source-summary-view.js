// Presentation only. All metrics are from the server's accepted upload receipt.
const fieldNames={employeeId:'Employee ID',unitNumber:'CCS number',reportedVin:'Reported VIN',reportedPlate:'Reported plate',vin:'VIN',plate:'License plate',plateState:'Plate state',driver:'Assigned driver',canDrive:'Can drive',drivesCCS:'Drives CCS vehicle',registrationExpiry:'Registration expiry',insuranceExpiry:'Insurance expiry',odometer:'Mileage',serviceVehicleNumber:'Services number',systemRole:'System role'};
const title=s=>fieldNames[s]||String(s||'').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,x=>x.toUpperCase());
const display=v=>v===null||v===undefined||v===''?'Not recorded':String(v);
export function sourceSummaryView(receipt,{esc,fmt,sourceTitle}){
 const r=receipt,driverSource=['cc','drivers','driverSystem','services'].includes(r.sourceId);
 const cards=driverSource?[['Source rows imported',r.rowCount],['Existing drivers matched',r.driverMatches,'good'],['Employee IDs updated',r.employeeIdsChanged],['New drivers added',r.driversAdded]]:[['Source rows imported',r.rowCount],['Existing vehicles matched',r.vehicleMatches,'good'],['Vehicle records added',r.vehiclesAdded],['Fields updated',r.changes.length]];
 const attention=r.attention||[],changes=r.changes||[],idChanges=changes.filter(c=>c.field==='employeeId'),otherChanges=changes.filter(c=>c.field!=='employeeId');
 const table=(entries,employeeOnly=false)=>'<div class="table-wrap source-summary-table"><table><thead><tr><th>'+ (employeeOnly?'Employee':'Record')+'</th>'+ (employeeOnly?'':'<th>Field</th>')+'<th>'+ (employeeOnly?'Previous ID':'Previous value')+'</th><th>'+ (employeeOnly?'Updated ID':'Updated value')+'</th></tr></thead><tbody>'+entries.map(c=>'<tr><td>'+esc(c.label)+'</td>'+(employeeOnly?'':'<td>'+esc(title(c.field))+'</td>')+'<td>'+esc(display(c.before))+'</td><td><strong>'+esc(display(c.after))+'</strong></td></tr>').join('')+'</tbody></table></div>';
 const grouped=new Map();
 for(const a of attention){const key=a.label||'Source row',items=grouped.get(key)||[];if(!items.some(x=>x.reason===a.reason))items.push(a);grouped.set(key,items)}
 return '<div class="source-receipt"><div class="source-receipt-banner"><span class="badge green">Accepted</span><div><strong>'+esc(sourceTitle)+' successfully updated</strong><small>'+esc(r.filename)+' · '+esc(fmt(r.acceptedAt))+'</small></div></div>'+
 '<div class="source-receipt-metrics">'+cards.map(([label,value,color])=>'<div class="source-receipt-metric '+(color||'')+'"><span>'+esc(label)+'</span><strong>'+esc(String(value??'—'))+'</strong></div>').join('')+'</div>'+
 (idChanges.length?'<section><h3>Employee ID updates</h3>'+table(idChanges,true)+'</section>':'')+
 (otherChanges.length?'<section><h3>Other saved changes <span class="muted">('+otherChanges.length+')</span></h3>'+table(otherChanges)+'</section>':!idChanges.length?'<p class="muted">No saved field changes recorded for this upload.</p>':'')+
 '<section><h3>Items requiring attention <span class="muted">('+attention.length+')</span></h3>'+(grouped.size?'<ul class="source-receipt-attention">'+[...grouped].map(([label,items])=>'<li><strong>'+esc(label)+'</strong><ul>'+items.map(a=>'<li>'+esc(a.reason)+(a.locator?' <small>· '+esc(a.locator)+'</small>':'')+'</li>').join('')+'</ul></li>').join('')+'</ul>':'<p>No outstanding discrepancies recorded in this upload.</p>')+'</section>'+
 ((r.warnings||[]).length?'<section><h3>Source warnings</h3><ul>'+r.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul></section>':'')+
 (r.archivedPreserved?'<p class="muted">'+esc(String(r.archivedPreserved))+' matched archived employee record(s); not automatically restored.</p>':'')+
 (r.historical?'<p class="muted">Historical summary reconstructed from saved comparison decisions and change history. Earlier automatic changes may not have been recorded.</p>':'')+
 '<div class="form-footer"><button type="button" class="primary" data-close="small-dialog">Done</button></div></div>';
}
