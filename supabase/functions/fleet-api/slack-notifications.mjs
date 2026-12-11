export const FLEET_CHANNEL='C0A65AH12BU';
export function issueMessage(issue){
 const severity={low:'GREEN · Low',medium:'YELLOW · Medium',high:'RED · High'}[issue.severity];
 return ['CCS Fleet — Driver issue report',`Driver: ${issue.driverName}`,`Vehicle: ${issue.vehicleLabel||'Not specified'}`,`Issue: ${issue.type}`,`Severity: ${severity}`,`Date: ${issue.occurredOn}`,`Comments: ${issue.comment}`,`Report ID: ${issue.id}`,'Fleet app: https://ccs-fleetapp.com/#drivers'].join('\n');
}
export async function notifyDriverIssue(issue,token,fetcher=fetch){return notifySlackText(issue.id,issueMessage(issue),token,fetcher);}
export async function notifySlackText(id,text,token,fetcher=fetch,grid=false){
 if(!token)return {status:'Failed',error:'Slack sending is not configured. Set FLEET_SLACK_BOT_TOKEN with chat:write permission.'};
 const blocks=[];
 if(grid){const lines=text.split('\n');let chunk='';for(const line of lines){if(chunk.length+line.length>2400){blocks.push({type:'section',text:{type:'mrkdwn',text:'```'+chunk.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'```'}});chunk='';}chunk+=line+'\n';}if(chunk)blocks.push({type:'section',text:{type:'mrkdwn',text:'```'+chunk.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'```'}});}
 else for(let start=0;start<text.length;start+=2500)blocks.push({type:'section',text:{type:'plain_text',text:text.slice(start,start+2500),emoji:false}});
 try{
  const response=await fetcher('https://slack.com/api/chat.postMessage',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({channel:FLEET_CHANNEL,text:text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),blocks,mrkdwn:false,parse:'none',unfurl_links:false,unfurl_media:false,client_msg_id:id}),signal:AbortSignal.timeout(10000)});
  if(response.status===429)return {status:'Failed',error:'Slack rate limit reached. Retry shortly.'};
  if(!response.ok)return {status:'Unknown',error:'Slack delivery could not be confirmed. Check the channel before resending.'};
  const result=await response.json();
  if(!result.ok)return {status:'Failed',error:'Slack rejected the message: '+String(result.error||'unknown_error').replace(/[^a-z_]/g,'').slice(0,80)};
  return {status:'Sent',messageTs:result.ts,channel:FLEET_CHANNEL,sentAt:new Date().toISOString()};
 }catch{return {status:'Unknown',error:'Slack delivery could not be confirmed. Check the channel before resending.'};}
}
// Persist only delivery metadata; do not overwrite concurrent fleet edits.
export async function saveDelivery(db,id,notification){
 for(let attempt=0;attempt<4;attempt++){
  const {data:row,error}=await db.from('fleet_state').select('revision,payload').eq('id',1).single();if(error)return false;
  const issue=(row.payload.records.driverIssues||[]).find(i=>i.id===id);if(!issue||issue.notification?.status!=='Sending')return false;
  issue.notification=notification;
  const {error:saveError}=await db.rpc('fleet_commit',{expected_revision:row.revision,next_payload:row.payload});
  if(!saveError)return true;if(saveError.code!=='40001')return false;
 }
 return false;
}
