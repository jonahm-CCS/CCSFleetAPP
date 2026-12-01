import test from 'node:test';import assert from 'node:assert/strict';
import {parseBancorpInvoice} from '../supabase/functions/fleet-api/bancorp-pdf.mjs';
import {bancorpLeaseRecords} from '../bancorp-leases.js';
const invoice=`Billing Date Invoice Number 10/30/2026 752204
Total Current Leases = 1 Lease Rental $452.93 $31.71 $484.64
Invoice# 752204 Example Page 2 of 2
Contract# 24984-100458
PAGE 2
Invoice# 752204 Example Page 2 of 2
VIN: 3GCNAAED1NG527360 2022 Chevrolet Silverado
LONGWOOD, FL
ISD: 11/01/2023 - FINALPMT: 11/10/2028 11/10/2026 Lease Rental $452.93 $31.71 $484.64
11/10/2026 Registration TTA $310.20 $0.00 $310.20
CURRENT LEASE CHARGES: $794.84`;
test('invoice crosses page breaks and separates rental, tax and one-time charges',()=>{const {rows}=parseBancorpInvoice(invoice);assert.equal(rows.length,1);assert.equal(rows[0].raw['Final payment date'],'2028-11-10');assert.equal(rows[0].raw.Charges.length,2);assert.equal(rows[0].raw.Charges[1].tax,0);assert.equal(rows[0].raw['Current lease charges'],794.84);assert.deepEqual(Object.keys(rows[0].fields),['vin','ownership']);});
test('incomplete, invalid VIN, count mismatch and amount mismatch fail without partial data',()=>{for(const text of [invoice.replace('CURRENT LEASE CHARGES: $794.84',''),invoice.replace('3GCNAAED1NG527360','3GCNAAEDING527360'),invoice.replace('Leases = 1','Leases = 2'),invoice.replace('$794.84','$794.85').replace('$452.93 $31.71 $484.64','$453.94 $31.71 $484.64'),invoice.replaceAll('$484.64','$484.60')])assert.throws(()=>parseBancorpInvoice(text));});
test('retains last accepted invoice after Excel upload, excludes canceled/mismatched evidence',()=>{const e={...parseBancorpInvoice(invoice).rows[0],vehicleId:'v',sourceId:'bancorp',uploadId:'pdf'},v={id:'v',vin:e.fields.vin};const uploads=[{id:'pdf',sourceId:'bancorp',status:'Accepted',uploadedAt:'2026-11-01'},{id:'xlsx',sourceId:'bancorp',status:'Accepted',uploadedAt:'2026-12-01'}];assert.equal(bancorpLeaseRecords(v,[e],uploads)[0].historical,true);assert.equal(bancorpLeaseRecords({...v,vin:'other'},[e],uploads).length,0);uploads[0].status='Canceled';assert.equal(bancorpLeaseRecords(v,[e],uploads).length,0);});
test('Bancorp Excel portfolio remains supported',async()=>{
 const {registerHooks}=await import('node:module');registerHooks({resolve(s,c,next){if(s==='npm:jszip@3.10.1')s=new URL('../node_modules/jszip/lib/index.js',import.meta.url).href;if(s==='npm:xml-js@1.6.11')s=new URL('../node_modules/xml-js/lib/index.js',import.meta.url).href;return next(s,c);}});
 const {default:JSZip}=await import('jszip');const {parseSource}=await import('../supabase/functions/fleet-api/source-parsers.mjs');const z=new JSZip();z.file('xl/workbook.xml','<workbook><sheets><sheet name="Vehicles" r:id="r1"/></sheets></workbook>');z.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>');const table=[['VIN/Serial Number','Asset Description','Plate Number','Plate State','Plate Expiration Date'],['3GCNAAED1NG527360','2022 Chevrolet Silverado','ABC123','NC','11/30/2027']];z.file('xl/worksheets/sheet1.xml','<worksheet><sheetData>'+table.map((r,i)=>`<row r="${i+1}">${r.map((v,j)=>`<c r="${String.fromCharCode(65+j)}${i+1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')+'</sheetData></worksheet>');const parsed=await parseSource('bancorp','portfolio.xlsx',await z.generateAsync({type:'nodebuffer'}));assert.equal(parsed.rows[0].fields.plate,'ABC123');assert.equal(parsed.rows[0].fields.registrationExpiry,'2027-11-30');assert.equal(parsed.rows[0].fields.ownership,'Bancorp, Lease');
});
