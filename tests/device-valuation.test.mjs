import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {valuation,deviceValueCents,deviceValueSummary,comparable,retailerUrl,safePriceUrl} from '../device-valuation.js';
import {matchingDeviceRows,companyDevicesCsv} from '../company-devices.js';
import {deviceOverview} from '../asset-overview.js';
const record=(id,fields)=>({id,status:'Active',fields});
test('researched comparables identify only specific models and handle explicit multi-unit records',()=>{
 const chromebook=record(1,{'What Type of Tech?':'Computer','Device ID #':'Lenovo IdeaPad 3i 15.6” FHD Chromebook x2 '});
 assert.equal(deviceValueCents(chromebook.fields),59998);
 assert.match(valuation(chromebook.fields)['Price Source'],/trackpin/);
 assert.equal(deviceValueCents({'What Type of Tech?':'Phone','Device ID #':'iPhone 163'}),null);
 assert.equal(deviceValueCents({'What Type of Tech?':'Computer','Device ID #':'Lenovo IdeaPad 3i 15.6”'}),null);
 assert.equal(comparable('Apple MacBook Neo')['Estimated Value (USD)'],'629.00');
 assert.equal(deviceValueCents({...chromebook.fields,'Estimated Value (USD)':''}),null);
 assert.equal(deviceValueCents({...chromebook.fields,'Estimated Value (USD)':'0.00'}),0);
});
test('value sorts numerically, missing values are last, CSV includes public price provenance but not credentials',()=>{
 const a=record(1,{'Device Model':'A','Estimated Value (USD)':'100.00','Price Source':'https://example.com/a','Price Checked':'2026-12-28','iCloud PW':'SECRET'});
 const b=record(2,{'Device Model':'B','Estimated Value (USD)':'9.99'});
 const c=record(3,{'Device Model':'C'});
 assert.deepEqual(matchingDeviceRows([a,b,c],'All devices','','Estimated Value (USD)','asc').map(d=>d.id),[2,1,3]);
 assert.deepEqual(matchingDeviceRows([a,b,c],'Unpriced').map(d=>d.id),[3]);
 const csv=companyDevicesCsv([a,b,c]);assert.match(csv,/Estimated Value \(USD\)/);assert.match(csv,/https:\/\/example.com\/a/);assert.doesNotMatch(csv,/SECRET/);
 assert.deepEqual(deviceValueSummary([a,b,c]),{priced:2,unpriced:1,valueCents:10999});
 assert.equal(deviceOverview([a,b,c]).valueCents,10999);
});
test('retailer search receives only the explicit model and permits only https source URLs',()=>{
 assert.equal(retailerUrl('iPhone 16 128 GB'),'https://www.amazon.com/s?k=iPhone%2016%20128%20GB');
 assert.equal(retailerUrl(''),'');assert.equal(safePriceUrl('javascript:alert(1)'),'');
 assert.equal(safePriceUrl('https://user:pw@example.com'),'');
});
test('vehicle uploads are scoped to the opened vehicle and state cards remain shared',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const sources=app.match(/function sources\(\)\{[^\n]+/)[0],docs=app.match(/function docsView\(v\)\{[^\n]+/)[0];
 assert.doesNotMatch(sources,/document-form|Vehicle supporting documents/);
 assert.match(sources,/stateCardsView/);
 assert.match(docs,/name="vehicleId" value="\$\{esc\(v.id\)\}"/);
 assert.match(docs,/id="document-form"/);assert.match(docs,/Registration/);
 assert.match(app,/if\(f.id==='document-form'\)openVehicle\(b.vehicleId,'docs'\)/);
});

test('known phone IMEI TAC identifies exact model and dated comparable without sharing full IMEI',async()=>{
 const {phoneModelFromImei,phoneValuationFromImei}=await import('../device-valuation.js');
 const makeImei=tac=>{const base=tac+'000000';const sum=[...base].reduce((sum,x,i)=>{const n=Number(x)*(i%2?2:1);return sum+Math.floor(n/10)+n%10},0);return base+(10-sum%10)%10};
 const imei=makeImei('35016850');
 assert.equal(phoneModelFromImei(imei).model,'Apple iPhone 15');
 assert.equal(phoneModelFromImei(imei).source,'https://swappa.com/imei/tac/35016850');
 assert.equal(phoneValuationFromImei(imei)['Estimated Value (USD)'],'388.99');
 assert.equal(deviceValueCents({'What Type of Tech?':'Phone',IMEI:imei}),38899);
 assert.equal(phoneModelFromImei('35016850'),null);
 assert.equal(phoneModelFromImei(makeImei('00000000')),null);
 assert.equal(phoneModelFromImei(imei.slice(0,-1)+((+imei.slice(-1)+1)%10)),null);
 assert.equal(deviceValueCents({'What Type of Tech?':'Phone',IMEI:imei,'Estimated Value (USD)':''}),null);
 assert.equal(deviceValueCents({'What Type of Tech?':'Phone',IMEI:imei,'Estimated Value (USD)':'425.00'}),42500);
});

test('phones missing IMEI metric includes blank, malformed and invalid-checksum IMEIs but excludes nonphones and valid unknown TACs',async()=>{
 const {validImei,phoneMissingImei}=await import('../device-valuation.js');
 const makeImei=tac=>{const base=tac+'000000';const sum=[...base].reduce((sum,x,i)=>{const n=Number(x)*(i%2?2:1);return sum+Math.floor(n/10)+n%10},0);return base+(10-sum%10)%10};
 const known=makeImei('35016850'),unknown=makeImei('99999999');
 const rows=[
  record(1,{'What Type of Tech?':'Phone',IMEI:''}),
  record(2,{'What Type of Tech?':'Phone',IMEI:'123'}),
  record(3,{'What Type of Tech?':'Phone',IMEI:known}),
  record(4,{'What Type of Tech?':'Computer',IMEI:''}),
  record(5,{'What Type of Tech?':'Phone',IMEI:unknown}),
  record(6,{'What Type of Tech?':'Phone',IMEI:known.slice(0,-1)+((+known.slice(-1)+1)%10)}),
  record(7,{'What Type of Tech?':'Phone',IMEI:'000000000000000'})
 ];
 assert.equal(validImei(known),true);assert.equal(validImei(unknown),true);
 assert.equal(phoneMissingImei(rows[3]),false);
 assert.deepEqual(matchingDeviceRows(rows,'Phones missing IMEI').map(d=>d.id),[1,2,6,7]);
 assert.equal(deviceOverview(rows).phonesMissingImei,4);
 assert.equal(companyDevicesCsv(matchingDeviceRows(rows,'Phones missing IMEI')).split('\r\n').length,5);
});
