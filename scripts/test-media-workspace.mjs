import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {editorialRoute} from '../studio/editorial-workspace.mjs';
import {inspectImage,MAX_IMAGE_BYTES} from '../studio/media-workspace.mjs';
import {inspectBucket,accountStorage,uploadBlock,usageLevel,MEDIA_LIMITS} from '../studio/media-usage.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW4sAAAAASUVORK5CYII=','base64');
test('image headers, dimensions and format limits',()=>{
 assert.deepEqual(inspectImage(png),{mime:'image/png',width:1,height:1});
 const oversized=Buffer.from(png);oversized.writeUInt32BE(6001,16);assert.throws(()=>inspectImage(oversized),/dimensions/);
 assert.throws(()=>inspectImage(Buffer.alloc(MAX_IMAGE_BYTES+1)),/5 MiB/);
 assert.throws(()=>inspectImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),/Only PNG/);
 assert.throws(()=>inspectImage(png.subarray(0,png.length-8)),/Invalid PNG/);
 const jpeg=Buffer.from([255,216,255,192,0,17,8,0,2,0,3,3,1,17,0,2,17,0,3,17,0,255,217,0]);
 const jpg=Buffer.concat([jpeg.subarray(0,-1),Buffer.from([255,217])]);assert.deepEqual(inspectImage(jpg),{mime:'image/jpeg',width:3,height:2});
 const webp=Buffer.alloc(30);webp.write('RIFF',0);webp.writeUInt32LE(22,4);webp.write('WEBPVP8X',8);webp.writeUInt32LE(10,16);webp[24]=2;webp[27]=1;
 assert.deepEqual(inspectImage(webp),{mime:'image/webp',width:3,height:2});webp[20]=2;assert.throws(()=>inspectImage(webp),/Animated/);
});
test('private media workspace requires active elevated staff, origin, rights, safe bytes and verified storage',async()=>{
 const sql=new DatabaseSync(':memory:');try{
 for(const file of ['0001_identity_and_editorial.sql','0002_authentication.sql','0003_editorial_workspace.sql','0004_editorial_generation.sql','0018_staff_media_library.sql','0019_staff_media_upload_lock.sql','0020_staff_media_metadata.sql'])sql.exec(readFileSync(new URL('../studio/migrations/'+file,import.meta.url),'utf8'));
 const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 const actors={};for(const role of ['owner','admin','author','reviewer']){actors[role]={id:role,role,status:'active',kind:'staff'};sql.prepare('INSERT INTO staff_accounts(id,issuer,subject,role,status,created_at) VALUES (?,?,?,?,?,?)').run(role,'issuer',role,role,'active',1)}
 const objects=new Map();let putCount=0;const bucket={async list(){return {objects:[...objects].map(([key,b])=>({key,size:b.length})),truncated:false}},async put(key,bytes,options){assert.match(key,/^private\/[a-f0-9-]{36}$/);assert.equal(options.onlyIf.etagDoesNotMatch,'*');if(objects.has(key))return null;putCount++;objects.set(key,new Uint8Array(bytes));return {key}},async get(key){const b=objects.get(key);return b?{size:b.byteLength,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}:null}};
 const site='https://admin.example.invalid',call=(path,actor,form=null,origin=site,storage=bucket)=>editorialRoute(new Request(site+path,form?{method:'POST',headers:{origin},body:form}:{}),DB,actor,1700000000,storage);
 const upload=(bytes=png,type='image/png')=>{const f=new FormData();f.set('image',new Blob([bytes],{type}),'private-original-name.png');for(const [k,v] of Object.entries({title:'Synthetic <img> title',alt:'A test image',caption:'Synthetic caption',credit:'Test author',rights:'Own work',permission:'yes'}))f.set(k,v);return f};
 assert.equal((await call('/studio/media',actors.owner,null,site,null)).status,503);
 for(const role of ['author','reviewer']){assert.equal((await call('/studio/media',actors[role])).status,200);assert.equal((await call('/studio/media/storage',actors[role])).status,403)}
 assert.equal((await call('/studio/media',actors.reviewer,upload())).status,403);
 assert.equal((await call('/studio/media',actors.owner,upload(),'https://evil.invalid')).status,403);
 const noRights=upload();noRights.delete('permission');assert.equal((await call('/studio/media',actors.owner,noRights)).status,422);
 const duplicate=upload();duplicate.append('title','another');assert.equal((await call('/studio/media',actors.owner,duplicate)).status,400);
 assert.equal((await call('/studio/media',actors.owner,upload(png,'image/jpeg'))).status,422);
 assert.equal((await call('/studio/media',actors.owner,upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')))).status,422);
 assert.equal(putCount,0);
 const empty=await call('/studio/media',actors.owner);assert.equal(empty.status,200);assert.match(await empty.text(),/No images uploaded yet/);
 const result=await call('/studio/media',actors.owner,upload());assert.equal(result.status,303);assert.equal(result.headers.get('location'),'/studio/media?saved=1');
 const asset=sql.prepare('SELECT * FROM staff_media_assets').get();assert.equal(asset.mime,'image/png');assert.equal(asset.width,1);assert.equal(asset.bytes,png.length);assert.equal(asset.uploaded_by,'owner');assert.equal(asset.title,'Synthetic <img> title');
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='media-uploaded' AND target_key=?").get(asset.id).n,1);
 assert.throws(()=>sql.prepare('UPDATE staff_media_assets SET title=? WHERE id=?').run('changed',asset.id),/immutable/);
 const page=await call('/studio/media?saved=1',actors.admin);const html=await page.text();assert.match(html,/aria-label="Open Synthetic &lt;img&gt; title"/);assert.match(html,/width="1" height="1"/);assert.doesNotMatch(html,/<h3>Synthetic/);assert.doesNotMatch(html,/private-original-name/);assert.match(page.headers.get('content-security-policy'),/img-src 'self'/);
 const url='/studio/media/'+asset.id+'/image',image=await call(url,actors.admin);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.match(image.headers.get('cache-control'),/no-store/);assert.equal(image.headers.get('x-content-type-options'),'nosniff');assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
 assert.equal((await call(url,actors.author)).status,200);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM staff_media_upload_lock').get().n,0);
 assert.doesNotMatch(html,/Storage and cost protection|Unregistered:|Account-wide storage monitoring/);
 const usage=await (await call('/studio/media/storage',actors.owner)).text();assert.match(usage,/Storage and cost protection/);assert.match(usage,/Unregistered: 0/);assert.match(usage,/Account-wide storage monitoring not configured/);
 objects.set('orphan',new Uint8Array(17));
 const mismatch=await call('/studio/media/storage',actors.owner);assert.match(await mismatch.text(),/Unregistered: 1/);
 const putsBefore=putCount;assert.equal((await call('/studio/media',actors.owner,upload())).status,409);
 assert.equal(putCount,putsBefore);assert.equal(sql.prepare('SELECT COUNT(*) n FROM staff_media_upload_lock').get().n,0);
 objects.delete('orphan');
 const list=bucket.list;bucket.list=async()=>{throw Error('Unavailable')};
 assert.equal((await call('/studio/media',actors.owner,upload())).status,409);assert.equal(putCount,putsBefore);bucket.list=list;
 const put=bucket.put;bucket.put=async()=>{throw Error('Ambiguous R2 failure')};
 assert.equal((await call('/studio/media',actors.owner,upload())).status,503);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM staff_media_upload_lock').get().n,1);
 bucket.put=put;assert.equal((await call('/studio/media',actors.owner,upload())).status,409);
 sql.prepare('DELETE FROM staff_media_upload_lock').run();
 assert.equal((await call('/studio/media/not-an-id/image',actors.owner)).status,404);
 const pendingUpload=upload();pendingUpload.set('title','Author pending image');
 assert.equal((await call('/studio/media',actors.author,pendingUpload)).status,303);
 const pending=sql.prepare("SELECT * FROM staff_media_current WHERE uploaded_by='author'").get();assert.equal(pending.approved,0);
 const pendingPath='/studio/media/'+pending.id;
 const grouped=await (await call('/studio/media',actors.owner)).text();
 assert.match(grouped,/data-media-status="pending"[\s\S]*Open Author pending image[\s\S]*data-media-status="approved"[\s\S]*Open Synthetic/);
 const authorGallery=await (await call('/studio/media?q=Author',actors.author)).text();assert.match(authorGallery,/Open Author pending image/);assert.doesNotMatch(authorGallery,/Open Synthetic/);
 assert.equal((await call('/studio/media?pendingPage=0',actors.owner)).status,400);
 assert.equal((await call('/studio/media?approvedPage=invalid',actors.owner)).status,400);
 assert.equal((await call(pendingPath+'/image',actors.reviewer)).status,404);
 assert.equal((await call(pendingPath,actors.author)).status,200);
 assert.doesNotMatch(await (await call('/studio/media',actors.reviewer)).text(),/Author pending image|Account-wide storage/);
 const edits=new URLSearchParams({version:'1',title:'Edited author image',alt:'Updated alt',caption:'Caption',credit:'Credit',rights:'Own work',permission:'yes'});
 assert.equal((await call(pendingPath+'/metadata',actors.author,edits)).status,303);
 assert.equal((await call(pendingPath+'/metadata',actors.author,edits)).status,409);
 assert.equal(sql.prepare('SELECT title FROM staff_media_metadata WHERE asset_id=? AND version=1').get(pending.id).title,'Author pending image');
 assert.equal((await call(pendingPath+'/approve',actors.author,new URLSearchParams({version:'2',confirm:'yes'}))).status,403);
 assert.equal((await call(pendingPath+'/approve',actors.admin,new URLSearchParams({version:'2',confirm:'yes'}))).status,303);
 assert.equal((await call(pendingPath+'/image',actors.reviewer)).status,200);
 assert.equal((await call(pendingPath+'/metadata',actors.author,new URLSearchParams({...Object.fromEntries(edits),version:'2'}))).status,403);
 objects.set('private/'+asset.id,new Uint8Array(png.length));assert.equal((await call(url,actors.owner)).status,503);
 sql.prepare("UPDATE staff_accounts SET status='disabled' WHERE id='owner'").run();assert.equal((await call('/studio/media',actors.owner)).status,403);
 }finally{sql.close()}
});

test('bounded inventory includes unregistered objects and reports missing or mismatched records',async()=>{
 const r=await inspectBucket({async list({cursor}){return cursor?{objects:[{key:'extra',size:5}],truncated:false}:{objects:[{key:'private/a',size:10},{key:'private/b',size:2}],truncated:true,cursor:'next'}}},[{id:'a',bytes:10},{id:'b',bytes:3},{id:'c',bytes:4}]);
 assert.deepEqual(r,{bytes:17,objects:3,unregistered:1,unregisteredBytes:5,mismatched:1,missing:1,level:'normal'});
 assert.match(uploadBlock(r,{state:'not-configured'}),/Reconcile|reconcile/);
 await assert.rejects(()=>inspectBucket({list:async()=>({objects:[],truncated:true,cursor:'same'})},[]));
 assert.equal(usageLevel(7e9,7e9,8e9,9e9),'warning');assert.equal(usageLevel(8e9,7e9,8e9,9e9),'critical');
 const full={bytes:MEDIA_LIMITS.bytes-1,objects:10};assert.match(uploadBlock(full,{state:'not-configured'},2),/quota/);
});
test('optional account metric integration is bounded to the official endpoint and fails safely',async()=>{
 const accountId='a'.repeat(32),token='synthetic-token';
 assert.deepEqual(await accountStorage({}),{state:'not-configured'});
 assert.deepEqual(await accountStorage({accountId}),{state:'unavailable',diagnostic:'Monitoring secret missing or invalid'});
 const fetcher=async(url,opts)=>{assert.equal(url,'https://api.cloudflare.com/client/v4/accounts/'+accountId+'/r2/metrics');assert.equal(opts.headers.authorization,'Bearer '+token);assert.equal(opts.redirect,'error');return Response.json({success:true,result:{standard:{published:{payloadSize:8e9,metadataSize:25},uploaded:{payloadSize:12,metadataSize:3}},infrequentAccess:{published:{payloadSize:0,metadataSize:0}}}})};
 const state=await accountStorage({accountId,token},fetcher);assert.equal(state.state,'available');assert.equal(state.bytes,8000000040);assert.equal(state.level,'critical');
 assert.match(uploadBlock({bytes:1,objects:1},{...state,bytes:8999999999},1),/9 GB/);
 assert.match(uploadBlock({bytes:1,objects:1},{state:'unavailable'}),/unavailable/);
 assert.deepEqual(await accountStorage({accountId,token},async()=>Response.json({success:true,result:{standard:{published:{payloadSize:0}}}})),{state:'unavailable',diagnostic:'Standard published metadataSize absent or invalid'});
 assert.deepEqual(await accountStorage({accountId,token},async()=>new Response(null,{status:403})),{state:'unavailable',diagnostic:'Cloudflare API HTTP 403'});
 assert.deepEqual(await accountStorage({accountId,token},async()=>{throw Error('secret '+token)}),{state:'unavailable',diagnostic:'API request failed before receiving a response'});
 assert.deepEqual(await accountStorage({accountId,token},async()=>new Response(token)),{state:'unavailable',diagnostic:'API returned non-JSON response'});
});
