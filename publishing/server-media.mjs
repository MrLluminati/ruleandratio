// Internal media processing primitive. Not a route or publication authorization.
// The future publisher must supply trusted current-review revalidation and account
// metrics, and must not bind the derivative bucket to an unrestricted public URL.
import {inspectImage,MAX_IMAGE_BYTES} from '../studio/media-workspace.mjs';

export const MEDIA_PROFILE='rr.cloudflare-webp.v1';
export const PUBLIC_MEDIA_LIMITS=Object.freeze({bytes:200*1024*1024,attempts:1000,accountStop:9e9});
export const specs=Object.freeze([
 Object.freeze({name:'featured',edge:1600,quality:82,maxBytes:900*1024}),
 Object.freeze({name:'thumbnail',edge:480,quality:78,maxBytes:180*1024})
]);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const ensure=(ok,message)=>{if(!ok)throw Error(message)};
const size=n=>Number.isSafeInteger(n)&&n>=0;
const stream=b=>new Response(b).body;
export async function mediaDigest(bytes){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
const ascii=(b,p,n)=>String.fromCharCode(...b.subarray(p,p+n));
export function inspectSanitizedWebp(b,spec){
 ensure(b instanceof Uint8Array&&b.length>=24&&b.length<=spec.maxBytes,'Invalid derivative size');
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 ensure(ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP'&&v.getUint32(4,true)===b.length-8,'Invalid derivative container');
 const seen=new Set();
 let p=12;
 while(p<b.length){
  ensure(p+8<=b.length,'Truncated derivative');
  const tag=ascii(b,p,4),len=v.getUint32(p+4,true),end=p+8+len;
  ensure(['VP8X','ALPH','VP8 ','VP8L'].includes(tag)&&!seen.has(tag)&&end+(len%2)<=b.length,'Unsupported derivative chunk');
  if(tag==='VP8X')ensure(p===12&&len===10&&(b[p+8]&~16)===0&&b[p+9]===0&&b[p+10]===0&&b[p+11]===0,'Unsupported extended derivative flags');
  if(tag==='ALPH')ensure(seen.has('VP8X')&&!seen.has('VP8 ')&&!seen.has('VP8L')&&len>0,'Invalid alpha chunk');
  if(len%2)ensure(b[end]===0,'Invalid derivative padding');
  seen.add(tag);p=end+len%2;
 }
 ensure(Number(seen.has('VP8 '))+Number(seen.has('VP8L'))===1&&(!seen.has('ALPH')||seen.has('VP8 ')),'Expected a single static WebP image');
 const dims=inspectImage(b);
 ensure(dims.mime==='image/webp'&&dims.width<=spec.edge&&dims.height<=spec.edge,'Derivative dimensions exceed limit');
 return {width:dims.width,height:dims.height};
}
// Count worst-case storage and every attempted transformation, even failures and
// deduplicated output. One atomic row update prevents concurrent oversubscription.
// No automatic refunds: reconciliation must be an explicit administrative task.
export async function reserveMediaBudget(db,variants,account,now){
 ensure(Array.isArray(variants)&&variants.length>=1&&variants.length<=2&&new Set(variants).size===variants.length&&variants.every(v=>specs.includes(v)),'Invalid transformation reservation');
 ensure(Number.isSafeInteger(now)&&now>0&&now<=253402300799,'Invalid reservation timestamp');
 ensure(account?.state==='available'&&size(account.bytes)&&account.infrequentBytes===0&&account.bytes+PUBLIC_MEDIA_LIMITS.bytes<PUBLIC_MEDIA_LIMITS.accountStop,'Account storage protection blocks media processing');
 const month=new Date(now*1000).toISOString().slice(0,7),bytes=variants.reduce((sum,v)=>sum+v.maxBytes,0);
 const row=await db.prepare('UPDATE public_media_budget SET period=?,attempts=CASE WHEN period=? THEN attempts+? ELSE ? END,reserved_bytes=reserved_bytes+? WHERE id=1 AND period<=? AND (CASE WHEN period=? THEN attempts ELSE 0 END)+?<=? AND reserved_bytes+?<=? RETURNING period,attempts,reserved_bytes').bind(month,month,variants.length,variants.length,bytes,month,month,variants.length,PUBLIC_MEDIA_LIMITS.attempts,bytes,PUBLIC_MEDIA_LIMITS.bytes).first();
 ensure(row&&row.period===month&&size(row.attempts)&&size(row.reserved_bytes),'Media processing budget exhausted or unavailable');
 return row;
}
async function boundedResponse(response,limit){
 ensure(response?.ok&&response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='image/webp'&&response.body,'Image transformation failed');
 const r=response.body.getReader(),chunks=[];let n=0;
 try{
  for(;;){
   const {done,value}=await r.read();if(done)break;
   ensure(value instanceof Uint8Array,'Invalid derivative stream');
   n+=value.length;ensure(n<=limit,'Derivative exceeds byte limit');chunks.push(value);
  }
 }catch(e){try{await r.cancel()}catch{}throw e}finally{r.releaseLock()}
 const b=new Uint8Array(n);let offset=0;for(const c of chunks){b.set(c,offset);offset+=c.length}return b;
}
const validateSource=source=>{
 ensure(source&&uuid.test(source.id)&&hash.test(source.sha256)&&size(source.bytes)&&source.bytes>=24&&source.bytes<=MAX_IMAGE_BYTES&&['image/png','image/jpeg','image/webp'].includes(source.mime)&&size(source.width)&&size(source.height)&&source.width>0&&source.height>0&&source.width<=6000&&source.height<=6000&&source.width*source.height<=24000000,'Invalid registered source image');
};
function rejectAnimatedPng(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(let p=8;p<bytes.length;){
  ensure(p+12<=bytes.length,'Invalid PNG chunks');
  const len=v.getUint32(p),tag=ascii(bytes,p+4,4);
  ensure(tag!=='acTL'&&tag!=='fcTL'&&tag!=='fdAT','Animated PNG is not supported');
  ensure(p+12+len<=bytes.length,'Invalid PNG chunks');p+=12+len;
 }
}
function matchesShape(d,source,edge){
 // EXIF orientation may swap axes. Scale down only; permit integer rounding.
 return [[source.width,source.height],[source.height,source.width]].some(([w,h])=>{
  const scale=Math.min(1,edge/Math.max(w,h));
  return Math.abs(d.width-Math.max(1,Math.round(w*scale)))<=1&&Math.abs(d.height-Math.max(1,Math.round(h*scale)))<=1&&d.width<=w&&d.height<=h;
 });
}
export async function prepareServerDerivatives({source,privateBucket,images,budgetDb,accountStorage,authorize,now,thumbnail=true}){
 validateSource(source);
 ensure(typeof authorize==='function'&&typeof accountStorage==='function','Trusted approval and storage guards required');
 ensure(await authorize()===true,'Current public media approval required');
 ensure(privateBucket&&images&&budgetDb,'Server media bindings unavailable');
 const object=await privateBucket.get('private/'+source.id);
 ensure(object&&object.size===source.bytes,'Registered original unavailable');
 const original=new Uint8Array(await object.arrayBuffer());
 ensure(original.length===source.bytes&&await mediaDigest(original)===source.sha256,'Original image integrity mismatch');
 const dims=inspectImage(original);
 ensure(dims.mime===source.mime&&dims.width===source.width&&dims.height===source.height,'Original image header mismatch');
 if(source.mime==='image/png')rejectAnimatedPng(original);
 const variants=thumbnail?specs:[specs[0]];
 await reserveMediaBudget(budgetDb,variants,await accountStorage(),now);
 const results=[];
 for(const spec of variants){
  ensure(await authorize()===true,'Current public media approval required');
  const transformed=await images.input(stream(original)).transform({width:spec.edge,height:spec.edge,fit:'scale-down'}).output({format:'image/webp',quality:spec.quality,anim:false});
  const bytes=await boundedResponse(transformed.response(),spec.maxBytes),d=inspectSanitizedWebp(bytes,spec);
  ensure(matchesShape(d,source,spec.edge),'Derivative resize or aspect ratio mismatch');
  const info=await images.info(stream(bytes));
  ensure(info&&info.width===d.width&&info.height===d.height,'Derivative decoder dimensions mismatch');
  const sha256=await mediaDigest(bytes);
  results.push({bytes,descriptor:{variant:spec.name,sha256,bytes:bytes.length,mime:'image/webp',width:d.width,height:d.height,src:'/portal-media/'+spec.name+'-'+sha256+'.webp'}});
 }
 ensure(await authorize()===true,'Current public media approval required');
 return results;
}
function objectKey(d){
 ensure(d&&hash.test(d.sha256)&&['featured','thumbnail'].includes(d.variant)&&d.src==='/portal-media/'+d.variant+'-'+d.sha256+'.webp','Invalid derivative reference');
 return 'derivatives/'+d.variant+'-'+d.sha256+'.webp';
}
async function verifyStored(bucket,key,d){
 const o=await bucket.get(key);
 ensure(o&&o.size===d.bytes,'Stored derivative unavailable');
 const b=new Uint8Array(await o.arrayBuffer()),spec=specs.find(s=>s.name===d.variant);
 ensure(b.length===d.bytes&&await mediaDigest(b)===d.sha256,'Stored derivative integrity mismatch');
 const dims=inspectSanitizedWebp(b,spec);
 ensure(d.mime==='image/webp'&&dims.width===d.width&&dims.height===d.height,'Stored derivative metadata mismatch');
 return true;
}
// The bucket must be private; serving will require an active published reference.
// Conditional create prevents replacement. Never delete a possibly shared object on failure.
export async function storeServerDerivative(bucket,output,authorize){
 ensure(typeof authorize==='function'&&await authorize()===true,'Current public media approval required');
 const {descriptor:d,bytes}=output,key=objectKey(d),spec=specs.find(s=>s.name===d.variant);
 const dims=inspectSanitizedWebp(bytes,spec);
 ensure(d.mime==='image/webp'&&bytes.length===d.bytes&&dims.width===d.width&&dims.height===d.height&&await mediaDigest(bytes)===d.sha256,'Derivative integrity mismatch before storage');
 ensure(await authorize()===true,'Current public media approval required');
 await bucket.put(key,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:'image/webp',cacheControl:'no-store'}});
 await verifyStored(bucket,key,d);
 return d;
}
