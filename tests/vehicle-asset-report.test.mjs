import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import JSZip from 'jszip';
import {assetReportRows,buildAssetReport} from '../vehicle-asset-report.js';
test('report preserves identifiers and actual zero mileage, does not infer purchase year or export private fields',()=>{
 const rows=assetReportRows([{unitNumber:'0002',year:'2026',vin:'1N6ED1CL9TN659950',make:'Nissan',model:'Frontier',odometer:0,createdAt:'2026-01-01',notes:'secret',ownership:'Lease'},{unitNumber:'0003',year:'2025',purchaseDate:'2024-12-30',odometer:'',odometerDate:'2026-02-31'},{mergedInto:'old'}],v=>v.unitNumber==='0002'?{amount:15000,estimated:true,basis:'Recorded cost median'}:{amount:null});
 assert.equal(rows.length,2);assert.equal(rows[0][0],'0002');assert.equal(rows[0][8],null);assert.equal(rows[0][9],15000);assert.match(rows[0][10],/^Estimate/);assert.equal(rows[0][11],0);assert.equal(rows[1][8],2024);assert.equal(rows[1][11],null);assert.equal(rows[1][12],null);assert.ok(!JSON.stringify(rows).includes('secret'));
});
test('valid zip includes typed cells, currency, filters, freeze panes, escaped literal text and exact missing counts',async()=>{
 const rows=assetReportRows([{unitNumber:'0002',year:'2026',make:'=X&Y',odometer:0,odometerDate:'2026-12-28'}],()=>({amount:12345.67,estimated:false,basis:'Recorded accounting cost'}));
 const zip=await JSZip.loadAsync(buildAssetReport(rows,{reportDate:'2026-12-28'}),{checkCRC32:true});
 const sheet=await zip.file('xl/worksheets/sheet1.xml').async('string');
 assert.match(sheet,/autoFilter ref="A6:M7"/);assert.match(sheet,/ySplit="6"/);assert.match(sheet,/0002/);assert.match(sheet,/=X&amp;Y/);assert.doesNotMatch(sheet,/<f>/);assert.match(sheet,/<c r="J7" s="5"><v>12345.67<\/v>/);assert.match(sheet,/<c r="L7" s="7"><v>0<\/v>/);assert.match(sheet,/1 purchase years \| 0 prices \/ values \| 0 mileage readings/);
 assert.match(await zip.file('xl/styles.xml').async('string'),/mm\/dd\/yyyy/);
});
test('vehicle register hooks up report and preserves CSV export',()=>{
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/data-asset-report="true"/);assert.match(app,/data-download-asset-report="true"/);assert.match(app,/if\(el.dataset.downloadAssetReport\)downloadAssetReport\(\)/);assert.match(app,/data-export-table="vehicles"/);
});
