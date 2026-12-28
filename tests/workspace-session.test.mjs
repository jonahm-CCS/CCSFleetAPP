import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWorkspaceSession} from '../workspace-session.js';
import {deviceAccess,unlock} from '../company-devices.js';
import {supplyAccess} from '../company-supplies.js';
const fixture=()=>{
 let derivations=0,loads=0,locks=0,deviceFailure=false,supplyFailure=false;
 const derive=async password=>{assert.equal(password,'fixture password');derivations++;return {proof:'derived'}};
 const c=createWorkspaceSession({
  deriveDevices:derive,deriveSupplies:derive,
  connectDevices:async cred=>{assert.equal(cred.proof,'derived');loads++;if(deviceFailure)throw Error('offline')},
  connectSupplies:async cred=>{assert.equal(cred.proof,'derived');loads++;if(supplyFailure)throw Error('offline')},
  lockDevices:()=>locks++,lockSupplies:()=>locks++
 });
 return {c,stats:()=>({derivations,loads,locks}),fail:(d,s)=>{deviceFailure=d;supplyFailure=s}};
};
test('one workspace sign-in connects both modules; refresh reuses credentials without deriving password again',async()=>{
 const f=fixture();assert.equal(f.c.isUnlocked(),false);
 assert.deepEqual(await f.c.unlock('fixture password'),{devices:true,supplies:true});
 assert.equal(f.c.isUnlocked(),true);
 assert.deepEqual(await f.c.refresh(),{devices:true,supplies:true});
 assert.equal(f.stats().derivations,2);assert.equal(f.stats().loads,4);
 f.c.lock();assert.equal(f.c.isUnlocked(),false);assert.equal(await f.c.refresh(),null);assert.equal(f.stats().locks,4);
});
test('one unavailable registry can retry without any extra password; neither success does not unlock',async()=>{
 const f=fixture();f.fail(true,false);
 assert.deepEqual(await f.c.unlock('fixture password'),{devices:false,supplies:true});
 assert.equal(f.c.isUnlocked(),true);
 f.fail(false,false);assert.deepEqual(await f.c.refresh(),{devices:true,supplies:true});assert.equal(f.stats().derivations,2);
 f.c.lock();f.fail(true,true);await assert.rejects(f.c.unlock('fixture password'),/Could not unlock/);assert.equal(f.c.isUnlocked(),false);
});
test('locking during a pending unlock prevents a late result from restoring the session',async()=>{
 let release;const waiting=new Promise(r=>release=r);
 const c=createWorkspaceSession({deriveDevices:()=>waiting,deriveSupplies:()=>waiting,connectDevices:()=>{throw Error('must not connect')},connectSupplies:()=>{throw Error('must not connect')},lockDevices:()=>{},lockSupplies:()=>{}});
 const attempt=c.unlock('fixture');c.lock();release({});assert.equal(await attempt,null);assert.equal(c.isUnlocked(),false);
});
test('device keys can reopen fresh encrypted records using the derived proof, matching the existing supply password',async()=>{
 const enc=new TextEncoder(),password='fixture password';
 const source=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 const material=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode('2e76a191650e78cf4ce083a26225e026'),iterations:600000},source,512));
 const wrap=await crypto.subtle.importKey('raw',material.slice(0,32),'AES-GCM',false,['encrypt']);
 const raw=crypto.getRandomValues(new Uint8Array(32)),aes=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
 const seal=async(key,bytes,extra={})=>{const iv=crypto.getRandomValues(new Uint8Array(12));return Buffer.concat([iv,Buffer.from(await crypto.subtle.encrypt({name:'AES-GCM',iv,...extra},key,bytes))]).toString('base64')};
 const envelope=await seal(wrap,raw);
 const auth=await deviceAccess(password),supply=await supplyAccess(password);
 assert.equal(auth.proof,supply.proof);
 let status='Active',owner='Test employee';
 const request=async({proof})=>{assert.equal(proof,auth.proof);return [{id:1,status,encrypted:envelope+'.'+await seal(aes,enc.encode(JSON.stringify({'Assigned User':owner})),{additionalData:enc.encode('1')})}]};
 const first=await auth.open(request);assert.equal(first.records[0].fields['Assigned User'],owner);
 status='Inactive';owner='Updated owner';const next=await auth.open(request);assert.equal(next.records[0].status,'Inactive');assert.equal(next.records[0].fields['Assigned User'],owner);
 assert.equal((await unlock(password,request)).records[0].status,'Inactive');
});
test('app prompts once on startup, keeps registry sessions on navigation, and exposes workspace lock',async()=>{
 const [app,index,device,supply]=await Promise.all(['app.js','index.html','company-devices.js','company-supplies.js'].map(f=>readFile(new URL('../'+f,import.meta.url),'utf8')));
 assert.match(app,/refresh\(\)\.then\(\(\)=>\{if\(!workspaceSession\.isUnlocked\(\)&&!small\.open\)openOverviewUnlock\(\)/);
 assert.match(app,/if\(page!=='devices'\)devices\.closeDetails\(\)/);
 assert.match(app,/if\(page!=='supplies'\)supplies\.closeDetails\(\)/);
 assert.doesNotMatch(app,/if\(page!=='(?:devices|supplies)'\)(?:devices|supplies)\.lock\(\)/);
 assert.match(app,/pagehide.*workspaceSession\.lock\(\)/);
 assert.match(index,/id="workspace-lock"/);
 assert.match(device,/if\(workspaceLock\)return;\s*timer=setTimeout/);
 assert.match(supply,/if\(workspaceLock\)return;timer=setTimeout/);
});
