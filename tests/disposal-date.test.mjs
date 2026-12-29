import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {disposalDate} from '../disposal-date.js';
test('disposal dates use dated notes, including escaped line breaks and restored/re-disposed vehicles',()=>{
 const v={id:'1',operationalState:'Disposed',notes:'Old note\\nDisposed 2026-11-06: old\nRestored 2026-11-10: returned\nDisposed 2026-12-28: sold'};
 assert.equal(disposalDate(v),'2026-12-28');
 assert.equal(disposalDate({...v,notes:'Accounting only\\nDisposed 2026-11-30: Duplicate'}),'2026-11-30');
 assert.equal(disposalDate({...v,operationalState:'Available'}),'');
});
test('unknown disposal dates stay unknown and ordinary recent review events are ignored',()=>{
 const v={id:'1',operationalState:'Disposed',notes:'Listed as TOTALED in Disposed Of tab',updatedAt:'2026-12-28'};
 const review={vehicleId:'1',time:'2026-12-29T04:43:06.219Z',action:'Review',before:null,after:v};
 assert.equal(disposalDate(v,[review]),'');
 assert.equal(disposalDate({...v,notes:'Disposed 2026-02-31: bad date'},[review]),'');
 const transition={vehicleId:'1',time:'2026-11-06T14:38:33.512Z',before:{operationalState:'Unknown'},after:v};
 assert.equal(disposalDate(v,[review,transition]),'2026-11-06');
 assert.equal(disposalDate({...v,notes:'Restored 2026-12-28: returned'},[transition]),'');
});
test('disposed table includes a sortable date column and date cells, CSV includes dates',()=>{
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/\['disposalDate','Date disposed'\]/);
 assert.match(app,/fmt\(disposalDate\(v,data.audit\)\)/);
 assert.match(app,/key==='disposalDate'\)return disposalDate/);
 assert.match(app,/\{disposalDate:disposalDate\(v,data.audit\)\}/);
});
