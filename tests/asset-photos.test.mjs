import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {derivePhotoKey,encryptPhoto,decryptPhoto,savePhotoQueue,photoPickerMarkup} from '../asset-photos.js';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
test('photo encryption round trips and binds asset, type, and photo ID',async()=>{
 const key=await derivePhotoKey(new Uint8Array(32).fill(3));
 const other=await derivePhotoKey(new Uint8Array(32).fill(4));
 const bytes=new Uint8Array([255,216,0,255,217]),id=crypto.randomUUID();
 const ciphertext=await encryptPhoto(key,'device','42',id,bytes);
 assert.deepEqual(await decryptPhoto(key,'device','42',id,ciphertext),bytes);
 for(const [k,t,o,i] of [[other,'device','42',id],[key,'supply','42',id],[key,'device','43',id],[key,'device','42',crypto.randomUUID()]])await assert.rejects(decryptPhoto(k,t,o,i,ciphertext));
 assert.notEqual(await encryptPhoto(key,'device','42',id,bytes),ciphertext);
});
test('photo queue retains unsuccessful uploads and stops after lock',async()=>{
 const photos=[{id:'a'},{id:'b'},{id:'c'}];
 const result=await savePhotoQueue({add:async p=>{if(p.id==='b')throw Error('failed')}},photos);
 assert.equal(result.saved,2);assert.deepEqual(result.failed,[photos[1]]);
 assert.deepEqual(await savePhotoQueue({add:()=>assert.fail()},photos,()=>false),{saved:0,failed:photos});
});
test('camera and multi-file selection are present in both add and detail flows',()=>{
 assert.match(photoPickerMarkup(true),/capture="environment"/);assert.match(photoPickerMarkup(),/multiple/);
 for(const file of ['company-devices.js','company-supplies.js']){
  const code=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  assert.match(code,/photoPickerMarkup\(true\)/);assert.match(code,/photoPickerMarkup\(\)/);
  assert.match(code,/await savePhotoQueue/);assert.match(code,/photoResult.failed/);assert.match(code,/derivePhotoKey/);
 }
});
test('storage is private and endpoint checks owner and authenticates',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261229190000_asset_photos_private.sql',import.meta.url),'utf8');
 assert.match(sql,/enable row level security/);assert.match(sql,/revoke all .*from public, anon, authenticated/);assert.match(sql,/unique\(kind,owner_id,slot\)/);
 const edge=readFileSync(new URL('../supabase/functions/asset-photos/index.ts',import.meta.url),'utf8');
 assert.match(edge,/access_hash/);assert.match(edge,/data.payload.items/);assert.match(edge,/eq\('owner_id',ownerId\)/);
});
