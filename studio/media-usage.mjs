// Current object payload inventory, not a billing meter.
export const MEDIA_LIMITS=Object.freeze({bytes:200*1024*1024,objects:200,accountWarning:7e9,accountCritical:8e9,accountStop:9e9});
const validSize=n=>Number.isSafeInteger(n)&&n>=0;
export function usageLevel(value,warning,critical,stop){
 return value>=stop?'blocked':value>=critical?'critical':value>=warning?'warning':'normal';
}
export async function inspectBucket(bucket,registry){
 if(typeof bucket?.list!=='function')throw Error('Bucket listing unavailable');
 const expected=new Map(registry.map(r=>['private/'+r.id,r.bytes])),seen=new Set();
 let bytes=0,objects=0,unregistered=0,unregisteredBytes=0,mismatched=0,cursor;
 for(let page=0;page<4;page++){
  const result=await bucket.list({limit:250,...(cursor?{cursor}:{})});
  if(!Array.isArray(result?.objects)||typeof result.truncated!=='boolean'||result.objects.length>250)throw Error('Invalid bucket listing');
  for(const item of result.objects){
   if(typeof item.key!=='string'||!validSize(item.size)||seen.has(item.key))throw Error('Invalid or changing bucket inventory');
   seen.add(item.key);objects++;bytes+=item.size;if(!validSize(bytes))throw Error('Invalid bucket total');
   if(!expected.has(item.key)){unregistered++;unregisteredBytes+=item.size}
   else if(expected.get(item.key)!==item.size)mismatched++;
  }
  if(!result.truncated){
   const missing=[...expected.keys()].filter(k=>!seen.has(k)).length;
   const ratio=Math.max(bytes/MEDIA_LIMITS.bytes,objects/MEDIA_LIMITS.objects);
   return {bytes,objects,unregistered,unregisteredBytes,mismatched,missing,level:usageLevel(ratio,0.7,0.8,1)};
  }
  if(typeof result.cursor!=='string'||!result.cursor||result.cursor===cursor)throw Error('Invalid bucket cursor');
  cursor=result.cursor;
 }
 throw Error('Bucket inventory exceeds safe scan bound');
}
// Cloudflare account REST metrics may lag and do not report GB-month billing or operations.
// Secrets are passed only to the fixed Cloudflare API endpoint, never to the browser.
// Diagnostics are fixed strings and numeric status codes only; never echo API bodies,
// headers, exception messages, account identifiers, tokens or object names.
export async function accountStorage(config={},fetcher=fetch){
 const {accountId,token}=config??{};
 const unavailable=diagnostic=>({state:'unavailable',diagnostic});
 if(!accountId&&!token)return {state:'not-configured'};
 if(!/^[a-f0-9]{32}$/i.test(accountId??''))return unavailable('Account ID missing or invalid');
 if(typeof token!=='string'||!token.trim())return unavailable('Monitoring secret missing or invalid');
 let r;
 try{
  // A timer-backed AbortController avoids depending on AbortSignal.timeout support.
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{r=await fetcher('https://api.cloudflare.com/client/v4/accounts/'+accountId+'/r2/metrics',{headers:{authorization:'Bearer '+token,accept:'application/json'},redirect:'error',signal:controller.signal});}
  finally{clearTimeout(timer)}
 }catch{return unavailable('API request failed before receiving a response')}
 if(!r.ok)return unavailable('Cloudflare API HTTP '+r.status);
 let data;
 try{data=await r.json()}catch{return unavailable('API returned non-JSON response')}
 if(data?.success!==true)return unavailable('API response did not indicate success');
 const standard=data?.result?.standard;
 if(!standard||typeof standard!=='object'||Array.isArray(standard))return unavailable('Standard storage metrics absent');
 if(!standard.published)return unavailable('Standard published metrics absent');
 const sum=(group,label)=>{
  if(group===undefined)return 0;
  if(!group||typeof group!=='object'||Array.isArray(group))throw Error(label+' group invalid');
  if(!validSize(group.payloadSize))throw Error(label+' payloadSize absent or invalid');
  if(!validSize(group.metadataSize))throw Error(label+' metadataSize absent or invalid');
  return group.payloadSize+group.metadataSize;
 };
 try{
  const bytes=sum(standard.published,'Standard published')+sum(standard.uploaded,'Standard uploaded');
  const ia=data.result.infrequentAccess;
  const infrequentBytes=ia?sum(ia.published,'Infrequent Access published')+sum(ia.uploaded,'Infrequent Access uploaded'):null;
  if(!validSize(bytes)||infrequentBytes!==null&&!validSize(infrequentBytes))return unavailable('Storage totals invalid');
  return {state:'available',bytes,infrequentBytes,level:usageLevel(bytes,MEDIA_LIMITS.accountWarning,MEDIA_LIMITS.accountCritical,MEDIA_LIMITS.accountStop)};
 }catch(e){return unavailable(e.message)}
}
export function uploadBlock(inventory,account,incoming=0){
 if(!inventory)return 'Actual bucket usage could not be verified.';
 if(inventory.unregistered||inventory.missing||inventory.mismatched)return 'Bucket and registry differ. Reconcile private storage before uploading.';
 if(inventory.objects>=MEDIA_LIMITS.objects||inventory.bytes+incoming>MEDIA_LIMITS.bytes||inventory.bytes>=MEDIA_LIMITS.bytes)return 'Private bucket quota reached.';
 if(account.state==='unavailable')return 'Configured account storage metrics are unavailable. Uploads paused for safety.';
 if(account.state==='available'&&account.bytes+incoming>=MEDIA_LIMITS.accountStop)return 'Account Standard storage safety threshold (9 GB) reached. Uploads paused.';
 if(account.state==='available'&&account.infrequentBytes>0)return 'Infrequent Access storage detected in this account; review billing before uploading.';
 return '';
}
