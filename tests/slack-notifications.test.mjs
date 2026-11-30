import test from 'node:test';import assert from 'node:assert/strict';
import {notifyDriverIssue,issueMessage,FLEET_CHANNEL} from '../supabase/functions/fleet-api/slack-notifications.mjs';
const issue={id:'issue',driverName:'Driver',vehicleLabel:'CCS 0002 · PLATE · VIN',type:'Speeding',severity:'high',occurredOn:'2026-11-30',comment:'Observed speeding <!channel>'};
test('notification includes all issue details and posts only to fleet channel as plain text',async()=>{
 let payload;const result=await notifyDriverIssue(issue,'test-token',async(url,options)=>{assert.equal(url,'https://slack.com/api/chat.postMessage');payload=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,ts:'123.4'})}});
 assert.equal(result.status,'Sent');assert.equal(payload.channel,FLEET_CHANNEL);assert.equal(payload.mrkdwn,false);assert.equal(payload.blocks[0].text.type,'plain_text');assert.ok(payload.text.includes('&lt;!channel&gt;'));
 for(const value of ['Driver','CCS 0002','Speeding','RED','2026-11-30','Observed speeding'])assert.ok(issueMessage(issue).includes(value));
});
test('missing credentials and definite rejections are retryable; uncertain network errors are not',async()=>{
 assert.equal((await notifyDriverIssue(issue,'')).status,'Failed');
 assert.equal((await notifyDriverIssue(issue,'token',async()=>({ok:true,json:async()=>({ok:false,error:'missing_scope'})}))).status,'Failed');
 assert.equal((await notifyDriverIssue(issue,'token',async()=>{throw Error('timeout')})).status,'Unknown');
});
