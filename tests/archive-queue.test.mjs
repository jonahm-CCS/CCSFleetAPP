import test from 'node:test';
import assert from 'node:assert/strict';
import {ArchiveQueue} from '../archive-queue.js';
const driver='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
function storage(){let value;return {getItem:()=>value,setItem:(k,v)=>{value=v;}};}
const queued={id,driver_id:driver,expected_version:5,status:'queued',attempts:0,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
test('archive submits once, preserves reason/version and completion is reported once',async()=>{
 let submitted=[],done=0,status='queued';const q=new ArchiveQueue({uuid:()=>id,storage:storage(),api:async(path,method,body)=>{if(method==='POST'){submitted.push(body);return queued;}return [{...queued,status}];},completed:()=>done++});
 assert.equal(q.enqueue(driver,5,'Left company'),true);assert.equal(q.enqueue(driver,5,'Left company'),false);assert.equal(q.pendingFor(driver).status,'submitting');await q.tick();assert.deepEqual(submitted,[{requestId:id,driverId:driver,version:5,note:'Left company'}]);assert.equal(q.pendingFor(driver).status,'queued');assert.equal(done,0);status='completed';await q.tick();await q.tick();assert.equal(done,1);assert.equal(q.pendingFor(driver),undefined);assert.equal(submitted.length,1);
});
test('network failure retries with same request id after reload, preserving the original version',async()=>{
 let time=10000,calls=0;const store=storage(),api=async(path,method,body)=>{if(method==='POST'){assert.equal(body.requestId,id);assert.equal(body.version,5);calls++;if(calls===1)throw Object.assign(Error('unavailable'),{status:500});return queued;}return [];};
 const q=new ArchiveQueue({storage:store,api,uuid:()=>id,now:()=>time});q.enqueue(driver,5,'Left company');await q.tick();assert.equal(q.pendingFor(driver).status,'submitting');assert.equal(calls,1);
 const reopened=new ArchiveQueue({storage:store,api,now:()=>time});await reopened.tick();assert.equal(calls,1);time+=6000;await reopened.tick();assert.equal(calls,2);assert.equal(reopened.pendingFor(driver).status,'queued');assert.equal(reopened.outbox.length,0);
});
test('validation or conflict is not retried or falsely reported as archived',async()=>{
 let calls=0,done=0;const q=new ArchiveQueue({storage:storage(),uuid:()=>id,api:async(p,m)=>{if(m==='POST'){calls++;throw Object.assign(Error('Review changed record'),{status:409});}return [];},completed:()=>done++});q.enqueue(driver,5,'Left company');await q.tick();await q.tick();assert.equal(calls,1);assert.equal(done,0);assert.equal(q.entries()[0].status,'failed');assert.equal(q.pendingFor(driver),undefined);
});
test('server conflict is shown without retrying an already accepted job',async()=>{
 let calls=0,done=0,status='queued';const q=new ArchiveQueue({uuid:()=>id,storage:storage(),api:async (p,m)=>{if(m==='POST'){calls++;return queued;}return [{...queued,status}];},completed:()=>done++});q.enqueue(driver,5,'Left company');await q.tick();status='conflict';await q.tick();await q.tick();assert.equal(q.entries()[0].status,'conflict');assert.equal(calls,1);assert.equal(done,0);
});
