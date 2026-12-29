import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recentVehicles} from '../recent-vehicles.js';
const now=Date.parse('2026-12-29T18:00:00Z');
const rows=[
 {id:'old',createdAt:'2026-08-01T12:00:00Z',updatedAt:'2026-12-29T00:00:00Z'},
 {id:'new',createdAt:'2026-12-28T10:00:00Z',unitNumber:'0158'},
 {id:'newest',createdAt:'2026-12-29T10:00:00Z',unitNumber:'0159'},
 {id:'disposed',createdAt:'2026-12-29T10:00:00Z',operationalState:'Disposed'},
 {id:'merged',createdAt:'2026-12-29T10:00:00Z',mergedInto:'new'},
 {id:'unknown',updatedAt:'2026-12-29T10:00:00Z'},
 {id:'future',createdAt:'2027-01-01T10:00:00Z'},
 {id:'month',createdAt:'2026-12-12T10:00:00Z'}
];
test('recent additions use createdAt, newest first, excluding disposed, merged, invalid or future dates',()=>{
 assert.deepEqual(recentVehicles(rows,30,now).map(v=>v.id),['newest','new','month']);
 assert.deepEqual(recentVehicles(rows,7,now).map(v=>v.id),['newest','new']);
 assert.deepEqual(recentVehicles(rows,'all',now).map(v=>v.id),['newest','new','month','old']);
 assert.equal(rows[0].id,'old');
});
test('button is adjacent to asset report and opens a date-filtered, clickable list',()=>{
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/Asset Report · Excel ↓<\/button><button type="button" data-recently-added="true">Recently Added/);
 assert.match(app,/recentVehicles\(data\.vehicles,days\)/);
 assert.match(app,/if\(el\.dataset\.recentOpen\)\{small\.close\(\);openVehicle/);
 assert.match(app,/data-recent-days/);
});
test('CSV exports only selected rows and explicit list fields, retaining CCS number formatting',async()=>{
 const {recentVehicleCsvRows,recentVehicleCsvHeaders}=await import('../recent-vehicles.js');
 const selected=recentVehicles([{id:'one',unitNumber:'0008',createdAt:'2026-12-28T18:00:00Z',year:2026,make:'Nissan',model:'Frontier',vin:'TESTVIN',notes:'private',ownership:'Lease'},{id:'outside',createdAt:'2026-01-01T12:00:00Z'}],30,now);
 const result=recentVehicleCsvRows(selected,()=> 'Leased · Bancorp');
 assert.equal(result.length,1);
 assert.deepEqual(Object.keys(result[0]),recentVehicleCsvHeaders);
 assert.equal(result[0]['CCS number'],'CCS 0008');
 assert.equal(result[0]['Ownership'],'Leased · Bancorp');
 assert.doesNotMatch(JSON.stringify(result),/private|outside/);
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/data-recent-download="true"/);
 assert.match(app,/recentReport\.rows,recentVehicleCsvHeaders/);
});
