import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildDeviceWelcomeLetter,deviceWelcomeValues,welcomeLetterFilename} from '../device-welcome-letter.js';
const template=readFileSync(new URL('../technology-welcome-template.pdf',import.meta.url));
const fields={'Assigned User':'Sample Employee','Phone Number':'555-012-3456','iphone PW':'12345','iCloud PW':'NEVER_EXPORT_ICLOUD','Mass360 PW':'NEVER_EXPORT_MDM','Date Assigned':'2026-12-28','Device ID #':'001'};
const hex=s=>Buffer.from(s).toString('hex');
test('welcome letter only maps assigned user, phone and actual device passcode',()=>{
 assert.deepEqual(deviceWelcomeValues(fields),{name:'Sample Employee',phone:'555-012-3456',passcode:'12345'});
 assert.deepEqual(deviceWelcomeValues({'Assigned User':'NA','Phone Number':'—','iCloud PW':'secret'}),{name:'',phone:'',passcode:''});
 assert.match(welcomeLetterFilename(fields,2,true),/^CCS-Device-Welcome-Sample-Employee-001-Private\.pdf$/);
});
test('PDF is generated locally, preserves source template, fills signed form fields without exporting other credentials',()=>{
 const safe=buildDeviceWelcomeLetter(template,fields);
 const privateCopy=buildDeviceWelcomeLetter(template,fields,{includePasscode:true});
 for(const pdf of [safe,privateCopy]){
  assert.deepEqual(Buffer.from(pdf.slice(0,template.length)),template);
  const tail=Buffer.from(pdf.slice(template.length)).toString();
  assert.ok(tail.includes(hex(fields['Assigned User'])));
  assert.ok(tail.includes(hex(fields['Phone Number'])));
  for(const key of ['iCloud PW','Mass360 PW','Date Assigned'])assert.ok(!tail.includes(hex(fields[key])));
  const xref=Number(tail.match(/startxref\s+(\d+)/)[1]);assert.equal(Buffer.from(pdf.slice(xref,xref+4)).toString(),'xref');
 }
 assert.ok(!Buffer.from(safe.slice(template.length)).toString().includes(hex(fields['iphone PW'])));
 assert.ok(Buffer.from(privateCopy.slice(template.length)).toString().includes(hex(fields['iphone PW'])));
 assert.ok(Buffer.from(privateCopy.slice(template.length)).toString().includes(hex('Private copy - do not post in Slack.')));
});
test('names and passcodes with PDF delimiters and Latin accents are encoded as inert text',()=>{
 const result=buildDeviceWelcomeLetter(template,{'Assigned User':'José (Test)\\','iphone PW':'(x)\\'}, {includePasscode:true});
 const tail=Buffer.from(result.slice(template.length)).toString();
 assert.match(tail,/<4a6f73e9202854657374295c> Tj/);
 assert.match(tail,/<2878295c> Tj/);
});
test('device-details UI offers safe and intentional private copies and checks the unlocked session',()=>{
 const code=readFileSync(new URL('../company-devices.js',import.meta.url),'utf8');
 assert.match(code,/data-welcome-letter/);
 assert.match(code,/data-welcome-download="safe"/);
 assert.match(code,/data-welcome-download="private"/);
 assert.match(code,/current!==session\|\|!panel.isConnected\|\|!small.open/);
});
