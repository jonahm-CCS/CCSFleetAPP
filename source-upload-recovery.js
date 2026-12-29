// Recover a lost import acknowledgement by checking the exact source and file
// hash against persisted state. Never blindly submit the file a second time.
async function sourceHash(base64){
 const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function previewWithRecovery(body,api,onRecovery=()=>{}){
 try{
  const job=await api('/api/source-upload/jobs','POST',body);
  if(job.status!=='complete')throw Object.assign(Error('Comparison did not complete.'),{status:0});
  return job.result;
 }catch(error){
  if(!body.sourceId||!body.base64||![0,409,546].includes(error.status)&&!(error.status>=500))throw error;
  onRecovery();
  let saved;
  try{saved=await api('/api/source-upload/status','POST',{sourceId:body.sourceId,hash:await sourceHash(body.base64)});}
  catch{throw Error('The comparison response was interrupted and its save status could not be confirmed. Refresh Source Comparison before retrying.');}
  if(saved.status==='Accepted'||saved.status==='Pending review'){
   try{return await api('/api/source-upload/'+encodeURIComponent(saved.id));}
   catch{throw Error(saved.status==='Accepted'?'The report was already accepted. Refresh Source Comparison to see it.':'The report is saved and pending review. Refresh Source Comparison and reopen the pending review.');}
  }
  if(saved.status==='Other pending review')throw Error('A different report is pending for this source. Open Source Comparison and finish or cancel that review before retrying.');
  throw Error('The comparison stopped before a saved upload could be found. Please retry once. No duplicate upload was submitted.');
 }
}
