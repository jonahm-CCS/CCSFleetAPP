import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {derivePhotoKey,encryptPhoto,decryptPhoto} from '../asset-photos.js';
import {createWorkspaceSession} from '../workspace-session.js';
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const edge=readFileSync(new URL('../supabase/functions/asset-photos/index.ts',import.meta.url),'utf8');
test('vehicle and inspection photos use independent encrypted owner scopes',async()=>{
 const key=await derivePhotoKey(new Uint8Array(32).fill(5));const id=crypto.randomUUID(),owner=crypto.randomUUID(),bytes=new Uint8Array([255,216,255,217]);
 for(const kind of ['vehicle','inspection']){const cipher=await encryptPhoto(key,kind,owner,id,bytes);assert.deepEqual(await decryptPhoto(key,kind,owner,id,cipher),bytes);await assert.rejects(decryptPhoto(key,kind==='vehicle'?'inspection':'vehicle',owner,id,cipher));await assert.rejects(decryptPhoto(key,kind,crypto.randomUUID(),id,cipher));}
});
test('workspace photo access is only available while unlocked',async()=>{
 const fixture={proof:'test',photoKey:{}};const s=createWorkspaceSession({deriveDevices:async()=>fixture,deriveSupplies:async()=>fixture,connectDevices:async()=>{},connectSupplies:async()=>{},lockDevices:()=>{},lockSupplies:()=>{}});
 assert.equal(s.photoAccess(),null);await s.unlock('test');assert.equal(s.photoAccess(),fixture);s.lock();assert.equal(s.photoAccess(),null);
});
test('vehicle photos, physical verification and inspection completion each mount the picker',()=>{
 assert.match(app,/\['photos','Photos'\]/);assert.match(app,/function vehiclePhotosView.*fleetPhotoPanel\('vehicle',v.id\)/);assert.match(app,/function verifyForm.*fleetPhotoPanel\('vehicle',v.id\)/);assert.match(app,/function inspectionCompletionModal.*fleetPhotoPanel\('inspection',i.id\).*mountFleetPhotoPanels\(small\)/);assert.match(app,/function inspectionPhotosModal.*fleetPhotoPanel\('inspection',i.id\)/);
 assert.match(app,/if\(f.id==='verify-form'\)\{requireSavedFleetPhotos\(f\)/);assert.match(app,/if\(f.id==='inspection-completion-form'\)\{requireSavedFleetPhotos\(f\)/);assert.match(app,/data-inspection-photos=/);
});
test('authenticated edge function verifies actual vehicle/inspection owner',()=>{
 assert.match(edge,/\['device','supply','vehicle','inspection'\]/);assert.match(edge,/access_hash/);assert.match(edge,/kind==='vehicle'\?'vehicles':'inspections'/);assert.match(edge,/\.contains\('payload',\{records:\{\[collection\]:\[\{id:ownerId\}\]\}\}\)/);assert.match(edge,/\.eq\('kind',kind\)\.eq\('owner_id',ownerId\)/);
});
