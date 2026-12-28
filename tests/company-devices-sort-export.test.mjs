import test from 'node:test';
import assert from 'node:assert/strict';
import {matchingDeviceRows,companyDevicesCsv} from '../company-devices.js';
const record=(id,status,type,code,user,number,division,city,date,extra={})=>({id,status,fields:{'What Type of Tech?':type,'Device ID #':code,'Assigned User':user,'Phone Number':number,Division:division,'City and State':city,'Date Assigned':date,...extra}});
const records=[
 record(1,'Active','Phone','10','Zebra','(555) 010-2000','Sales','Charlotte, NC','2026-12-02',{'IMEI':'123456789012345','Serial Number':'S-10','ICloud PW':'not-exported','Google PW':'not-exported','ICloud Email':'private@example.test'}),
 record(2,'Inactive','Phone','2','alpha','5550101000','Admin','Atlanta, GA','11/15/2026'),
 record(3,'Active','Computer','C1','Beta','','Operations','Austin, TX','2026-01-01'),
 record(4,'Unknown','Phone','20','','NA','','NA','')
];
const ids=(filter,query,key,direction)=>matchingDeviceRows(records,filter,query,key,direction).map(d=>d.id);
test('all seven column sort modes work in both directions with missing values last',()=>{
 const cases=[
 ['device',[3,2,1,4],[4,1,2,3]],
 ['status',[1,3,2,4],[4,2,1,3]],
 ['Assigned User',[2,3,1,4],[1,3,2,4]],
 ['Phone Number',[2,1,3,4],[1,2,3,4]],
 ['Division',[2,3,1,4],[1,3,2,4]],
 ['City and State',[2,3,1,4],[1,3,2,4]],
 ['Date Assigned',[3,2,1,4],[1,2,3,4]]
 ];
 for(const [key,asc,desc] of cases){
  assert.deepEqual(ids('All devices','',key,'asc'),asc,key);
  assert.deepEqual(ids('All devices','',key,'desc'),desc,key);
 }
 assert.deepEqual(records.map(d=>d.id),[1,2,3,4]);
});
test('filter, search and sort compose',()=>{
 assert.deepEqual(ids('Phones','','device','asc'),[2,1,4]);
 assert.deepEqual(ids('Active','5550102000','Assigned User','asc'),[1]);
 assert.deepEqual(ids('All devices','ZEBRA','Date Assigned','asc'),[1]);
 assert.deepEqual(ids('All devices','not-exported','device','asc'),[]);
});
test('CSV is limited to sorted matching inventory, with passwords excluded',()=>{
 const rows=matchingDeviceRows(records,'Phones','','device','asc');
 const csv=companyDevicesCsv(rows);
 assert.ok(csv.startsWith('\uFEFF"Device Type","Device ID","Status"'));
 assert.ok(csv.indexOf('"Phone","2","Inactive"')<csv.indexOf('"Phone","10","Active"'));
 assert.ok(csv.includes('"Charlotte, NC"'));
 assert.ok(csv.includes('123456789012345'));
 assert.ok(!csv.includes('not-exported'));
 assert.ok(!csv.includes('private@example.test'));
 assert.ok(!csv.includes('"Computer"'));
 assert.equal(companyDevicesCsv([]).split('\r\n').length,1);
});
test('CSV escapes embedded quotes, newlines and spreadsheet formulas',()=>{
 const d=record(5,'Active','Phone','5',' =HYPERLINK("fake")','+15550100000','A "quoted" division','City\nState','2026-12-01');
 const csv=companyDevicesCsv([d]);
 assert.ok(csv.includes('"\' =HYPERLINK(""fake"")"'));
 assert.ok(csv.includes('"\'+15550100000"'));
 assert.ok(csv.includes('"A ""quoted"" division"'));
 assert.ok(csv.includes('"City\nState"'));
});
