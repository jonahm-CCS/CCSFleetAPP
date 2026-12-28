import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {searchKey,matchesOption} from '../searchable-selects.js';

test('dropdown search continues to match normalized names, vehicle numbers and accented text',()=>{
 assert.equal(searchKey('  Véhi-cle 12 ABC  '),'vehicle12abc');
 assert.equal(matchesOption('CC 1234 — Driver Name','cc1234'),true);
 assert.equal(matchesOption('Warehouse','ware'),true);
 assert.equal(matchesOption('Office','warehouse'),false);
});

test('enhanced pickers expose a persistent visible, non-submitting options button and preserve the native select',async()=>{
 const picker=await readFile(new URL('../searchable-selects.js',import.meta.url),'utf8');
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(picker,/toggle\.type='button'/);
 assert.match(picker,/toggle\.className='search-picker-toggle'/);
 assert.match(picker,/search-picker-chevron/);
 assert.match(picker,/toggle\.setAttribute\('aria-expanded'/);
 assert.match(picker,/toggle\.addEventListener\('click'/);
 assert.match(picker,/input\.addEventListener\('click'/);
 assert.match(picker,/select\.value=option\.value/);
 assert.match(picker,/select\.dispatchEvent\(new Event\('change',\{bubbles:true\}\)\)/);
 assert.match(css,/\.search-picker \.search-picker-toggle\{/);
 assert.match(css,/\.search-picker-open \.search-picker-chevron\{/);
});

test('Asset Management branding and Company Vehicles navigation grouping preserve routes',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const index=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(index,/<title>CCS \| Asset Management<\/title>/);
 assert.match(index,/<strong>Asset Management<\/strong>/);
 assert.match(app,/class="nav-group" role="group" aria-labelledby="nav-company-vehicles-title"/);
 assert.match(app,/nav-group-title">Company Vehicles/);
 assert.match(app,/key==='inventory'\|\|key==='drivers'/);
 assert.match(app,/entry\[0\]==='drivers'\?'':renderNavButton\(entry\)/);
 assert.match(app,/inventory,devices:devices\.page,supplies:supplies\.page,review,sources,drivers:driversPage/);
 assert.match(css,/#nav \.nav-group\{[^}]*border:1px solid/);
});
