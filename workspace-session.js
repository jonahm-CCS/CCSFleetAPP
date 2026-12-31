// A single page-lifetime company session. Only derived non-exportable keys and the
// existing API proof are retained in memory, never the password or browser storage.
export function createWorkspaceSession({deriveDevices,deriveSupplies,connectDevices,connectSupplies,lockDevices,lockSupplies}){
 let credentials=null,generation=0,pending=null;
 const isUnlocked=()=>credentials!==null;
 function lock(){++generation;credentials=null;pending=null;lockDevices();lockSupplies()}
 async function connect(current,attempt){
  const results=await Promise.allSettled([
   Promise.resolve().then(()=>connectDevices(current.devices)),
   Promise.resolve().then(()=>connectSupplies(current.supplies))
  ]);
  if(attempt!==generation)return null;
  return {devices:results[0].status==='fulfilled',supplies:results[1].status==='fulfilled'};
 }
 async function unlock(password){
  lock();
  const attempt=generation;
  const [devices,supplies]=await Promise.all([deriveDevices(password),deriveSupplies(password)]);
  if(attempt!==generation)return null;
  const current={devices,supplies};
  const result=await connect(current,attempt);
  if(!result)return null;
  if(!result.devices&&!result.supplies){lock();throw Error('Could not unlock protected inventory. Check the company password or connection and retry.')}
  credentials=current;
  return result;
 }
 function refresh(){
  if(!credentials)return Promise.resolve(null);
  if(pending)return pending;
  const current=credentials,attempt=generation;
  const promise=connect(current,attempt).finally(()=>{if(pending===promise)pending=null});
  pending=promise;return promise;
 }
 return {unlock,refresh,lock,isUnlocked,photoAccess:()=>credentials?.supplies??null};
}
