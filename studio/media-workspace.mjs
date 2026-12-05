import {canStaff} from './permissions.mjs';
import {MEDIA_LIMITS,inspectBucket,accountStorage,uploadBlock,usageLevel} from './media-usage.mjs';
import {studioLayout,esc,date,link} from './editorial-ui.mjs';

export const MAX_IMAGE_BYTES=5*1024*1024;
const MAX_REQUEST=MAX_IMAGE_BYTES+32768,MAX_ASSETS=MEDIA_LIMITS.objects,MAX_TOTAL=MEDIA_LIMITS.bytes;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fail=(message,status=422)=>{throw Object.assign(Error(message),{status})};
const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
const first=(db,sql,...args)=>statement(db,sql,...args).first();
const active="EXISTS(SELECT 1 FROM staff_accounts WHERE id=? AND role=? AND status='active')";
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const objectKey=id=>'private/'+id;
const bytesLabel=n=>(n/1024).toFixed(1)+' KiB';
const textLimits={title:160,alt:500,caption:500,credit:300,rights:1000};

// Header and size checks, not a full image decoder or metadata sanitizer.
// Original bytes never leave the authenticated staff service in this phase.
export function inspectImage(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<24||bytes.length>MAX_IMAGE_BYTES)fail('Image must be between 24 bytes and 5 MiB');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),n=bytes.length;
 const ascii=(offset,s)=>offset+s.length<=n&&[...s].every((c,i)=>bytes[offset+i]===c.charCodeAt(0));
 let mime,width,height;
 if(bytes[0]===137&&ascii(1,'PNG')&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10){
  if(n<45||v.getUint32(8)!==13||!ascii(12,'IHDR')||v.getUint32(n-12)!==0||!ascii(n-8,'IEND'))fail('Invalid PNG header or ending');
  mime='image/png';width=v.getUint32(16);height=v.getUint32(20);
 }else if(bytes[0]===255&&bytes[1]===216){
  if(bytes[n-2]!==255||bytes[n-1]!==217)fail('Invalid JPEG ending');
  mime='image/jpeg';
  const sof=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  let p=2;
  while(p+3<n){
   if(bytes[p++]!==255)break;
   while(p<n&&bytes[p]===255)p++;
   const marker=bytes[p++];if(marker===0xda||marker===0xd9)break;
   if(p+2>n)break;
   const size=v.getUint16(p);if(size<2||p+size>n)break;
   if(sof.has(marker)&&size>=8){height=v.getUint16(p+3);width=v.getUint16(p+5);break}
   p+=size;
  }
 }else if(ascii(0,'RIFF')&&ascii(8,'WEBP')){
  if(v.getUint32(4,true)!==n-8)fail('Invalid WebP container size');
  mime='image/webp';
  const chunk=v.getUint32(16,true);
  if(chunk+20+(chunk%2)>n)fail('Invalid WebP chunk');
  if(ascii(12,'VP8X')&&chunk===10&&n>=30){
   if(bytes[20]&2)fail('Animated WebP is not supported');
   width=1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16);height=1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16);
  }else if(ascii(12,'VP8L')&&chunk>=5&&n>=25&&bytes[20]===47){
   const bits=v.getUint32(21,true);width=1+(bits&16383);height=1+((bits>>>14)&16383);
  }else if(ascii(12,'VP8 ')&&chunk>=10&&n>=30&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42){
   width=v.getUint16(26,true)&16383;height=v.getUint16(28,true)&16383;
  }
 }else fail('Only PNG, JPEG and WebP images are supported');
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>6000||height>6000||width*height>24000000)fail('Invalid or oversized image dimensions (maximum 6000 pixels per side and 24 megapixels)');
 return {mime,width,height};
}
async function readUpload(req){
 const type=req.headers.get('content-type')??'';
 if(!/^multipart\/form-data;\s*boundary=/i.test(type))fail('Multipart image upload required',415);
 const announced=req.headers.get('content-length');
 if(announced&&(!/^\d+$/.test(announced)||Number(announced)>MAX_REQUEST))fail('Upload too large',413);
 const reader=req.body?.getReader();if(!reader)fail('Missing upload');
 const chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_REQUEST){await reader.cancel();fail('Upload too large',413)}chunks.push(value)}
 const all=new Uint8Array(size);let offset=0;for(const c of chunks){all.set(c,offset);offset+=c.byteLength}
 let form;try{form=await new Response(all,{headers:{'content-type':type}}).formData()}catch{fail('Invalid multipart upload',400)}
 const allowed=['image',...Object.keys(textLimits),'permission'];
 for(const k of new Set(form.keys()))if(!allowed.includes(k)||form.getAll(k).length!==1)fail('Unexpected or duplicate upload field',400);
 if(form.get('permission')!=='yes')fail('Confirm permission and reporting restrictions before uploading');
 const data={};
 for(const [k,max] of Object.entries(textLimits)){
  const raw=form.get(k);if(typeof raw!=='string')fail('Missing '+k);
  const value=raw.trim();if((k!=='caption'&&!value)||value.length>max||/[\u0000-\u001f\u007f]/u.test(value))fail('Invalid '+k);
  data[k]=value;
 }
 const file=form.get('image');if(!(file instanceof Blob)||file.size>MAX_IMAGE_BYTES||!file.size)fail('Select an image of at most 5 MiB');
 const bytes=new Uint8Array(await file.arrayBuffer()),info=inspectImage(bytes);
 if(file.type&&file.type!=='application/octet-stream'&&file.type!==info.mime)fail('Image type does not match its header');
 return {...data,...info,bytes};
}
const all=async(db,sql,...args)=>(await statement(db,sql,...args).all()).results;
const lockRow=db=>first(db,'SELECT upload_id,created_at FROM staff_media_upload_lock WHERE singleton=1');
const registry=db=>all(db,'SELECT id,bytes FROM staff_media_assets ORDER BY id');
const scan=async(bucket,records)=>{try{return await inspectBucket(bucket,records)}catch{return null}};
const mib=n=>(n/1048576).toFixed(2)+' MiB';
const gb=n=>(n/1e9).toFixed(3)+' GB';
function storagePanel(records,inventory,account,lock){
 const used=records.reduce((n,r)=>n+r.bytes,0),registeredLevel=usageLevel(Math.max(used/MAX_TOTAL,records.length/MAX_ASSETS),.7,.8,1);
 const meter=(label,value,max,display,level)=>'<div class="media-meter" data-level="'+esc(level)+'"><span>'+esc(label)+'</span><strong>'+esc(display)+'</strong><progress aria-label="'+esc(label)+'" max="'+max+'" value="'+Math.min(value,max)+'"></progress><small>'+esc(({normal:'Within limit',warning:'Warning',critical:'Critical warning',blocked:'Limit reached'})[level])+'</small></div>';
 const blocked=lock?'Upload in progress or previous upload unresolved. New uploads are paused.':uploadBlock(inventory,account);
 const discrepancies=inventory?'<p>Bucket inventory: '+inventory.objects+' objects · '+mib(inventory.bytes)+' payload. Unregistered: '+inventory.unregistered+' ('+mib(inventory.unregisteredBytes)+'); missing: '+inventory.missing+'; size mismatch: '+inventory.mismatched+'.</p>':'<p class="warning">Actual bucket inventory unavailable; uploads are paused.</p>';
 const accountPanel=account.state==='available'?meter('Account-wide Standard storage (reported)',account.bytes,1e10,gb(account.bytes)+' / 10 GB',account.level)+'<p class="muted">Warning at 7 GB; critical at 8 GB; CMS upload stop at 9 GB. Cloudflare metrics may lag. Infrequent Access: '+(account.infrequentBytes===null?'not reported':gb(account.infrequentBytes))+'.</p>':'<p class="warning">'+(account.state==='not-configured'?'Account-wide storage monitoring not configured. Only the private bucket is protected.':'Configured account-wide metrics unavailable. Uploads are paused.')+'</p>'+(account.diagnostic?'<p class="muted">Monitoring diagnostic: '+esc(account.diagnostic)+'.</p>':'');
 return '<section class="media-storage"><h2>Storage and cost protection</h2><div class="media-meters">'+meter('Registered media',used,MAX_TOTAL,mib(used)+' / 200 MiB',registeredLevel)+meter('Image slots',records.length,MAX_ASSETS,records.length+' / 200',usageLevel(records.length/MAX_ASSETS,.7,.8,1))+(inventory?meter('Actual bucket payload',inventory.bytes,MAX_TOTAL,mib(inventory.bytes)+' / 200 MiB',inventory.level):'')+'</div>'+discrepancies+accountPanel+(blocked?'<p class="warning" role="alert">'+esc(blocked)+'</p>':'')+'<p class="muted">Staging limits: warning at 70%, critical at 80%, upload cap at 200 MiB or 200 objects. These are current usage snapshots, not monthly billable GB-months, Class A/B operation totals or a payment cap. Billing alerts are configured separately in Cloudflare.</p><div class="actions"><a href="/studio/media">Refresh usage</a><a href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">Cloudflare billing and R2 metrics</a></div></section>';
}
function renderLibrary(rows,total,page,saved,records,inventory,account,lock){
 const field=(key,label,required=true)=>'<label>'+esc(label)+'<input name="'+key+'" maxlength="'+textLimits[key]+'"'+(required?' required':'')+'></label>';
 const form='<section><details class="media-upload"><summary>Add Media</summary><p class="muted">Private staging only. PNG, JPEG or WebP; maximum 5 MiB, 6000 pixels per side and 24 megapixels. Do not upload confidential case materials, personal data or restricted images.</p><form method="post" action="/studio/media" enctype="multipart/form-data"><label>Image file<input type="file" name="image" accept="image/png,image/jpeg,image/webp" required></label>'+field('title','Image title')+field('alt','Alternative text')+field('caption','Caption (optional)',false)+field('credit','Attribution / credit')+field('rights','Copyright or licence information')+'<label class="check"><input type="checkbox" name="permission" value="yes" required> I confirm the image may be stored for editorial use and is not subject to privacy or reporting restrictions.</label><button type="submit">Upload image</button></form></details></section>';
 const cards=rows.map(r=>'<article class="media-card"><img src="/studio/media/'+esc(r.id)+'/image" alt="'+esc(r.alt_text)+'" loading="lazy"><div><h3>'+esc(r.title)+'</h3><p class="muted">'+esc(r.mime)+' · '+esc(r.width)+' × '+esc(r.height)+' · '+esc(bytesLabel(r.bytes))+'</p><dl><dt>Alternative text</dt><dd>'+esc(r.alt_text)+'</dd>'+(r.caption?'<dt>Caption</dt><dd>'+esc(r.caption)+'</dd>':'')+'<dt>Attribution</dt><dd>'+esc(r.credit)+'</dd><dt>Rights</dt><dd>'+esc(r.rights_note)+'</dd><dt>Uploaded (UTC)</dt><dd>'+esc(date(r.created_at))+'</dd></dl></div></article>').join('');
 return (saved?'<p class="success">Image uploaded to the private library.</p>':'')+'<p class="muted">Images remain private. Featured image assignment and publication are separate future steps. Metadata and original bytes are immutable in this release.</p>'+storagePanel(records,inventory,account,lock)+(lock||uploadBlock(inventory,account)?'':form)+'<section><h2>Media library</h2><p class="muted">'+esc(total)+' of '+MAX_ASSETS+' image slots · Page '+page+'</p><div class="media-grid">'+(cards||'<p>No images uploaded yet.</p>')+'</div><div class="actions">'+(page>1?link('/studio/media?page='+(page-1),'Previous','button secondary'):'')+(page*12<total?link('/studio/media?page='+(page+1),'Next','button secondary'):'')+'</div></section>';
}
export async function mediaRoute(req,db,actor,now,bucket,metrics={}){
 const layout=(title,body,status=200)=>studioLayout(title,body,status,{actor,active:'media',breadcrumb:'Media library',mediaImages:true});
 try{
  if(!canStaff(actor,'studio:read')||!['owner','admin'].includes(actor.role))fail('Access denied',403);
  if(!await first(db,'SELECT id FROM staff_accounts WHERE id=? AND role=? AND status=?',actor.id,actor.role,'active'))fail('Access denied',403);
  if(!bucket||typeof bucket.put!=='function'||typeof bucket.get!=='function')fail('Private media storage is not configured. Configure the MEDIA R2 binding and staff migration.',503);
  const url=new URL(req.url),match=url.pathname.match(/^\/studio\/media\/([^/]+)\/image$/);
  if(match){
   if(req.method!=='GET')fail('Method not allowed',405);
   if(!idPattern.test(match[1]))fail('Image not found',404);
   const asset=await first(db,'SELECT id,sha256,mime,bytes FROM staff_media_assets WHERE id=?',match[1]);if(!asset)fail('Image not found',404);
   return await verifiedMediaResponse(bucket,asset);
  }
  if(url.pathname!=='/studio/media')fail('Not found',404);
  if(req.method==='GET'){
   const raw=url.searchParams.get('page')??'1';if(!/^[1-9]\d{0,3}$/.test(raw))fail('Invalid page',400);
   const page=Number(raw),records=await registry(db),total=records.length;
   const lock=await lockRow(db),inventory=lock?null:await scan(bucket,records),account=await accountStorage(metrics);
   const currentLock=lock||await lockRow(db);
   const rows=(await statement(db,'SELECT * FROM staff_media_assets ORDER BY created_at DESC,id LIMIT 12 OFFSET ?',(page-1)*12).all()).results;
   return layout('Media library',renderLibrary(rows,total,page,url.searchParams.get('saved')==='1',records,currentLock?null:inventory,account,currentLock));
  }
  if(req.method!=='POST')fail('Method not allowed',405);
  if(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site')fail('Origin rejected',403);
  if(await lockRow(db))fail('Upload in progress or previous upload unresolved. Ask an administrator to reconcile if it persists.',409);
  const used=await first(db,'SELECT COUNT(*) AS n,COALESCE(SUM(bytes),0) AS total FROM staff_media_assets');
  if(used.n>=MAX_ASSETS||used.total>=MAX_TOTAL)fail('Private media quota reached',409);
  const data=await readUpload(req);
  if(used.total+data.bytes.length>MAX_TOTAL)fail('Private media quota reached',409);
  const digest=await sha(data.bytes),id=crypto.randomUUID(),tx=crypto.randomUUID();
  // Serialize the actual bucket preflight and write across Worker instances.
  // Never auto-expire this lock: a terminated invocation may have written an object.
  try{await db.batch([
   statement(db,'INSERT INTO studio_mutation_guards(id,allowed) VALUES (?,CASE WHEN '+active+' AND NOT EXISTS(SELECT 1 FROM staff_media_upload_lock) THEN 1 ELSE 0 END)',tx,actor.id,actor.role),
   statement(db,'INSERT INTO staff_media_upload_lock(singleton,upload_id,actor_id,created_at,bytes) VALUES (1,?,?,?,?)',id,actor.id,now,data.bytes.length),
   statement(db,'DELETE FROM studio_mutation_guards WHERE id=?',tx)
  ])}catch{fail('Another upload is in progress or the media upload lock needs reconciliation.',409)}
  let attempted=false;
  try{
   const inventory=await scan(bucket,await registry(db)),account=await accountStorage(metrics),blocked=uploadBlock(inventory,account,data.bytes.length);
   if(blocked)fail(blocked,409);
   attempted=true;
   const stored=await bucket.put(objectKey(id),data.bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:data.mime}});
   if(!stored)fail('Image could not be stored; upload lock retained for reconciliation.',503);
  }catch(e){
   if(!attempted)await statement(db,'DELETE FROM staff_media_upload_lock WHERE upload_id=?',id).run();
   if(attempted)fail('Image write could not be confirmed. Uploads paused until private storage is reconciled.',503);
   throw e;
  }
  // A transactional D1 guard rechecks role and quota. If a write is ambiguous, retain
  // the unreferenced private object for later reconciliation rather than delete a committed asset.
  try{await db.batch([
   statement(db,'INSERT INTO studio_mutation_guards(id,allowed) VALUES (?,CASE WHEN '+active+' AND EXISTS(SELECT 1 FROM staff_media_upload_lock WHERE upload_id=?) AND (SELECT COUNT(*) FROM staff_media_assets)<? AND (SELECT COALESCE(SUM(bytes),0) FROM staff_media_assets)+?<=? THEN 1 ELSE 0 END)',tx,actor.id,actor.role,id,MAX_ASSETS,data.bytes.length,MAX_TOTAL),
   statement(db,'INSERT INTO staff_media_assets(id,sha256,mime,bytes,width,height,title,alt_text,caption,credit,rights_note,uploaded_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',id,digest,data.mime,data.bytes.length,data.width,data.height,data.title,data.alt,data.caption,data.credit,data.rights,actor.id,now),
   statement(db,'INSERT INTO audit_events(id,actor_staff_id,action,target_key,revision_hash,occurred_at,details_json) VALUES (?,?,?,?,?,?,?)',crypto.randomUUID(),actor.id,'media-uploaded',id,null,now,JSON.stringify({sha256:digest,bytes:data.bytes.length,mime:data.mime})),
   statement(db,'DELETE FROM staff_media_upload_lock WHERE upload_id=?',id),
   statement(db,'DELETE FROM studio_mutation_guards WHERE id=?',tx)
  ])}catch{fail('Image registration failed; no retry is automatic. Ask an administrator to reconcile private storage.',409)}
  return new Response(null,{status:303,headers:{location:'/studio/media?saved=1','cache-control':'no-store, private','referrer-policy':'no-referrer'}});
 }catch(e){return layout('Media library','<p>'+esc(e.status?e.message:'Media storage could not complete the request. Verify the storage binding and database migration.')+'</p><a href="/studio/media">Return to media library</a>',e.status??503)}
}

// Caller must establish document or library authorization before invoking this helper.
export async function verifiedMediaResponse(bucket,asset){
   const object=await bucket.get(objectKey(asset.id));
   if(!object||object.size!==asset.bytes||asset.bytes>MAX_IMAGE_BYTES)fail('Image unavailable',503);
   const bytes=await object.arrayBuffer();if(bytes.byteLength!==asset.bytes||await sha(bytes)!==asset.sha256)fail('Image integrity check failed',503);
   return new Response(bytes,{headers:{'content-type':asset.mime,'content-length':String(asset.bytes),'content-disposition':'inline','cache-control':'no-store, private','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin','content-security-policy':"default-src 'none'; sandbox",'referrer-policy':'no-referrer'}});
}
