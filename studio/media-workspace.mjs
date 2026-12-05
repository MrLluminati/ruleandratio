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
const fieldNames={title:'Image title',alt:'Image description (alt text)',caption:'Caption',credit:'Image source / credit',rights:'Permission to use'};
const elevated=a=>['owner','admin'].includes(a.role);
const visibility='(? IN (\'owner\',\'admin\') OR approved=1 OR uploaded_by=?)';
export const mediaVisible=(asset,actor)=>!!asset&&(elevated(actor)||asset.approved===1||asset.uploaded_by===actor.id);
export const mediaEditable=(asset,actor)=>!!asset&&(elevated(actor)||actor.role==='author'&&asset.uploaded_by===actor.id&&asset.approved===0);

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
  const raw=form.get(k);if(typeof raw!=='string')fail('Enter '+fieldNames[k]+'.');
  const value=raw.trim();if((k!=='caption'&&!value)||value.length>max||/[\u0000-\u001f\u007f]/u.test(value))fail('Check '+fieldNames[k]+' (maximum '+max+' characters).');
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
 return '<section class="media-storage"><h2>Storage and cost protection</h2><div class="media-meters">'+meter('Registered media',used,MAX_TOTAL,mib(used)+' / 200 MiB',registeredLevel)+meter('Image slots',records.length,MAX_ASSETS,records.length+' / 200',usageLevel(records.length/MAX_ASSETS,.7,.8,1))+(inventory?meter('Actual bucket payload',inventory.bytes,MAX_TOTAL,mib(inventory.bytes)+' / 200 MiB',inventory.level):'')+'</div>'+discrepancies+accountPanel+(blocked?'<p class="warning" role="alert">'+esc(blocked)+'</p>':'')+'<p class="muted">Staging limits: warning at 70%, critical at 80%, upload cap at 200 MiB or 200 objects. These are current usage snapshots, not monthly billable GB-months, Class A/B operation totals or a payment cap. Billing alerts are configured separately in Cloudflare.</p><div class="actions"><a href="/studio/media/storage">Refresh usage</a><a href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">Cloudflare billing and R2 metrics</a></div></section>';
}
const requiredMark='<span class="required-mark" aria-hidden="true"> *</span>';
const field=(key,label,value='',required=true,hint='',placeholder='',prefix='upload')=>'<label><span>'+esc(label)+(required?requiredMark:'')+'</span><input aria-label="'+esc(label)+'" name="'+key+'" maxlength="'+textLimits[key]+'" value="'+esc(value)+'" placeholder="'+esc(placeholder)+'"'+(required?' required':'')+' aria-describedby="media-hint-'+prefix+'-'+key+'"><small id="media-hint-'+prefix+'-'+key+'">'+esc(hint)+'</small></label>';
const fields=r=>{const make=(...args)=>field(...args,r?'attachment':'upload');return make('title','Image title',r?.title,true,'A short name to identify and find this image.','e.g. Supreme Court of India')+make('alt','Image description (alt text)',r?.alt_text,true,'Describe what the image shows for readers using screen readers.','e.g. Front view of the Supreme Court building')+make('caption','Caption',r?.caption,false,'Text shown below the image, if needed.','e.g. Supreme Court, New Delhi')+make('credit','Image source / credit',r?.credit,true,'Name the creator, photographer or source.','e.g. Rule & Ratio or photographer name')+make('rights','Permission to use',r?.rights_note,true,'State why we may use this image: original work, licence or permission.','e.g. Original work; CC BY 4.0; written permission');};
const privatePermission='<label class="check"><input type="checkbox" name="permission" value="yes" required><span>I confirm the image may be stored for editorial use and is not subject to privacy or reporting restrictions.'+requiredMark+'</span></label>';
export const uploadForm='<dialog class="media-dialog media-upload-dialog" id="media-upload-dialog" aria-labelledby="media-upload-title"><div class="heading-row"><h2 id="media-upload-title">Add Media</h2><button type="button" class="button secondary" data-close-upload>Close</button></div><p class="muted">PNG, JPEG or WebP · Maximum 5 MiB · Up to 6000 pixels per side and 24 megapixels. Do not upload confidential or restricted material.</p><p class="muted media-required-note">'+requiredMark+' Required fields</p><form method="post" action="/studio/media" enctype="multipart/form-data" data-media-upload><label><span>Choose image'+requiredMark+'</span><input type="file" aria-label="Choose image" name="image" accept="image/png,image/jpeg,image/webp" required></label>'+fields(null)+privatePermission+'<p data-upload-status role="status" aria-live="polite" hidden></p><div class="actions"><button type="submit">Upload image</button><a href="/studio/media" data-check-upload hidden>Check Media Library</a></div></form></dialog>';
const mediaPath=r=>'/studio/media/'+esc(r.id);
const statusLabel=r=>r.approved?'Approved for reuse':'Pending approval';
const hidden=(name,value)=>'<input type="hidden" name="'+esc(name)+'" value="'+esc(value)+'">';
function attachment(r,actor){
 const metadata='<dl><dt>Format</dt><dd>'+esc(r.mime)+'</dd><dt>Dimensions</dt><dd>'+r.width+' × '+r.height+'</dd><dt>File size</dt><dd>'+esc(bytesLabel(r.bytes))+'</dd><dt>Uploaded (UTC)</dt><dd>'+esc(date(r.created_at))+'</dd><dt>Metadata version</dt><dd>'+r.version+'</dd><dt>Status</dt><dd>'+statusLabel(r)+'</dd></dl>';
 const details=mediaEditable(r,actor)?'<form method="post" action="'+mediaPath(r)+'/metadata">'+hidden('version',r.version)+fields(r)+privatePermission+'<button type="submit">Save changes</button></form>':'<dl><dt>Image title</dt><dd>'+esc(r.title)+'</dd><dt>Alternative text</dt><dd>'+esc(r.alt_text)+'</dd><dt>Caption</dt><dd>'+esc(r.caption)+'</dd><dt>Attribution</dt><dd>'+esc(r.credit)+'</dd><dt>Rights</dt><dd>'+esc(r.rights_note)+'</dd></dl>';
 const approval=elevated(actor)&&!r.approved?'<form method="post" action="'+mediaPath(r)+'/approve">'+hidden('version',r.version)+'<label class="check"><input type="checkbox" name="confirm" value="yes" required> I approve this metadata version for reuse by staff.</label><button type="submit">Approve media</button></form>':'';
 return '<dialog class="media-dialog" id="attachment-'+esc(r.id)+'" data-attachment-dialog aria-labelledby="attachment-title"><div class="heading-row"><h2 id="attachment-title">Attachment details</h2><a class="button secondary" href="/studio/media" data-close-media>Close</a></div><div class="attachment-grid"><div class="attachment-image"><img src="'+mediaPath(r)+'/image" alt="'+esc(r.alt_text)+'"></div><div class="attachment-details">'+metadata+details+approval+'<p class="muted">Metadata changes create a new version and do not alter previously saved article revisions. Standalone approval permits staff reuse, not publication.</p></div></div></dialog>';
}
// Shared browser-only upload controller; no server data in executable code.
export function bindMediaUpload(upload,open,onSuccess=null){
 if(!upload||!open||!upload.showModal)return;
  open.addEventListener('click',()=>{
   if(onSuccess&&confirmed){form.reset();confirmed=false;uncertain=false;status.hidden=true;check.hidden=true;submit.disabled=false;submit.textContent='Upload image'}
   upload.showModal();
  });
  upload.querySelector('[data-close-upload]').addEventListener('click',()=>upload.close());
  upload.addEventListener('close',()=>{if(onSuccess)open.focus();else if(confirmed)location.assign('/studio/media?saved=1');else if(uncertain)location.assign('/studio/media');else open.focus()});
  const form=upload.querySelector('[data-media-upload]'),submit=form.querySelector('button[type=submit]'),close=upload.querySelector('[data-close-upload]'),status=form.querySelector('[data-upload-status]'),check=form.querySelector('[data-check-upload]');
  let busy=false,uncertain=false,confirmed=false;
  if(onSuccess){check.target='_blank';check.rel='noopener noreferrer';}
  const notify=(message,kind)=>{status.hidden=false;status.textContent=message;status.className=kind};
  upload.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  close.addEventListener('click',e=>{if(busy)e.preventDefault()},true);
  form.addEventListener('submit',async e=>{
   e.preventDefault();
   if(busy||uncertain)return;
   const data=new FormData(form);
   busy=true;submit.disabled=true;close.disabled=true;form.setAttribute('aria-busy','true');submit.textContent='Uploading…';
   notify('Uploading image and checking storage permissions. Please do not submit again.','muted');
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
   try{
    const response=await fetch('/studio/media',{method:'POST',body:data,headers:{Accept:'application/json'},credentials:'same-origin',redirect:'manual',signal:controller.signal});
    if(response.type==='opaqueredirect'||!response.headers.get('content-type')?.includes('application/json'))throw Error('Unconfirmed response');
    const result=await response.json();
    if(result?.schema!=='rr.media-upload.v1')throw Error('Unconfirmed response');
    if(response.ok&&result.ok===true){
     uncertain=true;submit.textContent='Uploaded';
     if(onSuccess){onSuccess(result.asset);notify('Image uploaded and selected. Close this dialogue to continue editing.','success');check.hidden=true;}
     else{check.href='/studio/media?saved=1';notify('Image uploaded successfully. Open the Media Library to view it.','success');check.hidden=false;}
     confirmed=true;
    }else if(result.ok===false&&typeof result.message==='string'){
     uncertain=![400,413,415,422].includes(response.status);
     notify(result.message+(uncertain?' Check the Media Library before retrying.':''),'warning');check.hidden=!uncertain;
    }else throw Error('Unconfirmed response');
   }catch{
    uncertain=true;notify('Upload result could not be confirmed. The image may have been stored. Check the Media Library before trying again.','warning');check.hidden=false;
   }finally{
    clearTimeout(timer);busy=false;close.disabled=false;form.removeAttribute('aria-busy');submit.disabled=uncertain;if(submit.textContent!=='Uploaded')submit.textContent='Upload image';
   }
  });
}
function mediaDialogClient(){
 const attachment=document.querySelector('[data-attachment-dialog]');
 if(attachment){
  attachment.showModal();
  attachment.addEventListener('close',()=>location.assign('/studio/media'));
  attachment.querySelector('[data-close-media]')?.addEventListener('click',e=>{e.preventDefault();attachment.close()});
 }
 bindMediaUpload(document.getElementById('media-upload-dialog'),document.querySelector('[data-open-upload]'));
}
function renderLibrary(groups,saved,actor,query,selected,blocked){
 const canUpload=actor.role!=='reviewer'&&!blocked;
 const toolbar='<div class="media-toolbar"><form class="media-search" method="get" action="/studio/media"><label for="media-query">Search media</label><div><input id="media-query" type="search" name="q" value="'+esc(query)+'" maxlength="160" placeholder="Search media by title"><button type="submit">Search</button>'+(query?link('/studio/media','Clear','button secondary'):'')+'</div></form>'+(canUpload?'<button type="button" data-open-upload aria-haspopup="dialog" aria-controls="media-upload-dialog">+ Add Media</button>':'')+'</div>';
 const pageLink=(key,n)=>'/studio/media?'+new URLSearchParams({q:query,pendingPage:String(key==='pending'?n:groups.pending.page),approvedPage:String(key==='approved'?n:groups.approved.page)});
 const section=(key,label)=>{
  const {rows,total,page}=groups[key];
  const cards=rows.map(r=>'<article class="media-card"><a href="'+mediaPath(r)+'" aria-label="Open '+esc(r.title)+'" title="'+esc(r.title)+'"><img src="'+mediaPath(r)+'/image" alt="'+esc(r.alt_text)+'" width="'+r.width+'" height="'+r.height+'" loading="lazy"></a></article>').join('');
  return '<section class="media-section" data-media-status="'+key+'" aria-label="'+label+'"><div class="media-section-heading"><h2>'+label+'</h2><span class="muted">'+total+' '+(total===1?'image':'images')+'</span></div>'+(cards?'<div class="media-grid">'+cards+'</div>':'<p class="muted media-empty">'+(query?'No matching images.':'No images uploaded yet.')+'</p>')+((page>1||page*24<total)?'<div class="actions media-pagination">'+(page>1?link(pageLink(key,page-1),'Previous','button secondary'):'')+'<span class="muted">Page '+page+'</span>'+(page*24<total?link(pageLink(key,page+1),'Next','button secondary'):'')+'</div>':'')+'</section>';
 };
 return (saved?'<p class="success" role="status">'+esc(saved)+'</p>':'')+'<p class="muted">Private editorial media. Article approval and administrator release authorization remain required before publication.</p>'+toolbar+(actor.role!=='reviewer'&&blocked?'<p class="warning">Uploads are temporarily unavailable. Contact an administrator.</p>':'')+(actor.role!=='reviewer'?section('pending','Pending approval'):'')+section('approved','Approved')+(canUpload?uploadForm:'')+(selected?attachment(selected,actor):'');
}
async function metadataForm(req,keys){
 if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))fail('Form encoding required',415);
 const reader=req.body?.getReader();if(!reader)fail('Missing form',400);
 const decoder=new TextDecoder();let body='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();fail('Request too large',413)}body+=decoder.decode(value,{stream:true})}
 const form=new URLSearchParams(body+decoder.decode());
 for(const k of new Set(form.keys()))if(!keys.includes(k)||form.getAll(k).length!==1)fail('Unexpected or duplicate field',400);
 return form;
}
const redirect=url=>new Response(null,{status:303,headers:{location:url,'cache-control':'no-store, private','referrer-policy':'no-referrer'}});
export async function mediaRoute(req,db,actor,now,bucket,metrics={}){
 const jsonUpload=req.method==='POST'&&new URL(req.url).pathname==='/studio/media'&&req.headers.get('accept')==='application/json';
 const uploadResult=(ok,message,status,asset)=>Response.json({schema:'rr.media-upload.v1',ok,message,...(asset?{asset}:{})},{status,headers:{'cache-control':'no-store, private','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
 const layout=(title,body,status=200,storage=false,dialog=false)=>studioLayout(title,body,status,{actor,active:storage?'storage':'media',breadcrumb:storage?'Administration / Storage & Usage':'Media library',mediaImages:!storage,client:dialog?'function(){const bindMediaUpload=('+bindMediaUpload.toString()+');('+mediaDialogClient.toString()+')();}':null,authoring:false,mediaConnect:dialog});
 try{
  if(!canStaff(actor,'studio:read'))fail('Access denied',403);
  if(!await first(db,'SELECT id FROM staff_accounts WHERE id=? AND role=? AND status=?',actor.id,actor.role,'active'))fail('Access denied',403);
  if(!bucket||typeof bucket.put!=='function'||typeof bucket.get!=='function')fail('Private media storage is not configured. Configure the MEDIA R2 binding and staff migration.',503);
  const url=new URL(req.url),match=url.pathname.match(/^\/studio\/media\/([^/]+)(?:\/(image|metadata|approve))?$/);
  if(req.method==='POST'&&(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site'))fail('Origin rejected',403);
  if(url.pathname==='/studio/media/storage'){
   if(!elevated(actor))fail('Access denied',403);
   if(req.method!=='GET')fail('Method not allowed',405);
   const records=await registry(db),lock=await lockRow(db),inventory=lock?null:await scan(bucket,records),account=await accountStorage(metrics),currentLock=lock||await lockRow(db);
   return layout('Storage & Usage',storagePanel(records,currentLock?null:inventory,account,currentLock),200,true);
  }
  let selected=null;
  if(match){
   if(!idPattern.test(match[1]))fail('Image not found',404);
   selected=await first(db,'SELECT * FROM staff_media_current WHERE id=?',match[1]);
   if(!mediaVisible(selected,actor))fail('Image not found',404);
   if(match[2]==='image'){
    if(req.method!=='GET')fail('Method not allowed',405);
    return await verifiedMediaResponse(bucket,selected);
   }
   if(match[2]==='metadata'||match[2]==='approve'){
    if(req.method!=='POST')fail('Method not allowed',405);
    const approve=match[2]==='approve';
    if(approve?!elevated(actor):!mediaEditable(selected,actor))fail('Access denied',403);
    const form=await metadataForm(req,approve?['version','confirm']:['version','permission',...Object.keys(textLimits)]);
    if(form.get('version')!==String(selected.version))fail('Metadata changed. Reload before saving.',409);
    if(approve&&(selected.approved||form.get('confirm')!=='yes'))fail('Explicit pending media approval required',422);
    if(!approve&&form.get('permission')!=='yes')fail('Confirm permission and reporting restrictions');
    const data={};
    if(!approve)for(const [k,max] of Object.entries(textLimits)){
     const raw=form.get(k),v=raw?.trim();if(typeof raw!=='string'||(k!=='caption'&&!v)||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))fail('Check '+fieldNames[k]+' (maximum '+max+' characters).');data[k]=v;
    }
    if(approve)await verifiedMediaResponse(bucket,selected);
    if(!approve&&data.title===selected.title&&data.alt===selected.alt_text&&data.caption===selected.caption&&data.credit===selected.credit&&data.rights===selected.rights_note)return redirect('/studio/media/'+selected.id);
    const tx=crypto.randomUUID(),version=approve?selected.version:selected.version+1;
    const guard='EXISTS(SELECT 1 FROM staff_media_current WHERE id=? AND version=? AND '+(approve?"approved=0 AND ? IN ('owner','admin')":"(? IN ('owner','admin') OR uploaded_by=? AND approved=0 AND ?='author')") +')';
    const args=approve?[selected.id,selected.version,actor.role]:[selected.id,selected.version,actor.role,actor.id,actor.role];
    const writes=approve?[statement(db,'INSERT INTO staff_media_approvals(asset_id,version,approved_by,approved_at) VALUES (?,?,?,?)',selected.id,version,actor.id,now)]:[statement(db,'INSERT INTO staff_media_metadata(asset_id,version,title,alt_text,caption,credit,rights_note,edited_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)',selected.id,version,data.title,data.alt,data.caption,data.credit,data.rights,actor.id,now)];
    try{await db.batch([statement(db,'INSERT INTO studio_mutation_guards(id,allowed) VALUES (?,CASE WHEN '+active+' AND '+guard+' THEN 1 ELSE 0 END)',tx,actor.id,actor.role,...args),...writes,statement(db,'INSERT INTO audit_events(id,actor_staff_id,action,target_key,revision_hash,occurred_at,details_json) VALUES (?,?,?,?,?,?,?)',crypto.randomUUID(),actor.id,approve?'media-approved':'media-metadata-edited',selected.id,null,now,JSON.stringify({version})),statement(db,'DELETE FROM studio_mutation_guards WHERE id=?',tx)])}catch{fail('Media changed or access was revoked. Reload.',409)}
    return redirect('/studio/media/'+selected.id+'?saved='+(approve?'approved':'metadata'));
   }
  }else if(url.pathname!=='/studio/media')fail('Not found',404);
  if(req.method==='GET'){
   const query=(url.searchParams.get('q')??'').trim();
   const pendingRaw=url.searchParams.get('pendingPage')??'1',approvedRaw=url.searchParams.get('approvedPage')??'1';
   if(query.length>160||![pendingRaw,approvedRaw].every(v=>/^[1-9]\d{0,3}$/.test(v)))fail('Invalid media filter',400);
   const clause=visibility+" AND (?='' OR instr(lower(title),lower(?))>0) AND approved=?",args=[actor.role,actor.id,query,query];
   const groups={};
   for(const [key,approved,raw] of [['pending',0,pendingRaw],['approved',1,approvedRaw]]){
    const total=(await first(db,'SELECT COUNT(*) AS n FROM staff_media_current WHERE '+clause,...args,approved)).n;
    const page=Math.min(Number(raw),Math.max(1,Math.ceil(total/24)));
    const rows=await all(db,'SELECT * FROM staff_media_current WHERE '+clause+' ORDER BY created_at DESC,id LIMIT 24 OFFSET ?',...args,approved,(page-1)*24);
    groups[key]={total,page,rows};
   }
   const saved=({1:'Image uploaded to the private library.',metadata:'Metadata version saved. Pending approval.',approved:'Media approved for reuse.'})[url.searchParams.get('saved')];
   const blocked=!!await lockRow(db);
   return layout('Media library',renderLibrary(groups,saved,actor,query,selected,blocked),200,false,true);
  }
  if(req.method!=='POST'||match)fail('Method not allowed',405);
  if(actor.role==='reviewer')fail('Access denied',403);
  if(await lockRow(db))fail(elevated(actor)?'Upload in progress or previous upload unresolved. Ask an administrator to reconcile if it persists.':'Uploads are temporarily unavailable. Contact an administrator.',409);
  const used=await first(db,'SELECT COUNT(*) AS n,COALESCE(SUM(bytes),0) AS total FROM staff_media_assets');
  if(used.n>=MAX_ASSETS||used.total>=MAX_TOTAL)fail(elevated(actor)?'Private media quota reached':'Uploads are temporarily unavailable. Contact an administrator.',409);
  const data=await readUpload(req);
  if(used.total+data.bytes.length>MAX_TOTAL)fail(elevated(actor)?'Private media quota reached':'Uploads are temporarily unavailable. Contact an administrator.',409);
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
   if(blocked)fail(elevated(actor)?blocked:'Uploads are temporarily unavailable. Contact an administrator.',409);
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
   statement(db,'INSERT INTO staff_media_metadata(asset_id,version,title,alt_text,caption,credit,rights_note,edited_by,created_at) VALUES (?,1,?,?,?,?,?,?,?)',id,data.title,data.alt,data.caption,data.credit,data.rights,actor.id,now),
   ...(elevated(actor)?[statement(db,'INSERT INTO staff_media_approvals(asset_id,version,approved_by,approved_at) VALUES (?,1,?,?)',id,actor.id,now)]:[]),
   statement(db,'INSERT INTO audit_events(id,actor_staff_id,action,target_key,revision_hash,occurred_at,details_json) VALUES (?,?,?,?,?,?,?)',crypto.randomUUID(),actor.id,'media-uploaded',id,null,now,JSON.stringify({sha256:digest,bytes:data.bytes.length,mime:data.mime})),
   statement(db,'DELETE FROM staff_media_upload_lock WHERE upload_id=?',id),
   statement(db,'DELETE FROM studio_mutation_guards WHERE id=?',tx)
  ])}catch{fail('Image registration failed; no retry is automatic. Ask an administrator to reconcile private storage.',409)}
  if(jsonUpload)return uploadResult(true,'Image uploaded to the private library.',201,{id,version:1,title:data.title,alt:data.alt,caption:data.caption,credit:data.credit,rights:data.rights,width:data.width,height:data.height,approved:elevated(actor)});
  return new Response(null,{status:303,headers:{location:'/studio/media?saved=1','cache-control':'no-store, private','referrer-policy':'no-referrer'}});
 }catch(e){const message=e.status?e.message:'Media storage could not complete the request. Contact an administrator.';if(jsonUpload)return uploadResult(false,message,e.status??503);return layout('Media library','<p>'+esc(message)+'</p><a href="/studio/media">Return to media library</a>',e.status??503)}
}

// Caller must establish document or library authorization before invoking this helper.
export async function verifiedMediaResponse(bucket,asset){
   const object=await bucket.get(objectKey(asset.id));
   if(!object||object.size!==asset.bytes||asset.bytes>MAX_IMAGE_BYTES)fail('Image unavailable',503);
   const bytes=await object.arrayBuffer();if(bytes.byteLength!==asset.bytes||await sha(bytes)!==asset.sha256)fail('Image integrity check failed',503);
   return new Response(bytes,{headers:{'content-type':asset.mime,'content-length':String(asset.bytes),'content-disposition':'inline','cache-control':'no-store, private','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin','content-security-policy':"default-src 'none'; sandbox",'referrer-policy':'no-referrer'}});
}
