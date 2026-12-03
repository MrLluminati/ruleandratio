import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {editorialRoute} from '../studio/editorial-workspace.mjs';
import {inspectImage,MAX_IMAGE_BYTES} from '../studio/media-workspace.mjs';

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
 for(const file of ['0001_identity_and_editorial.sql','0002_authentication.sql','0003_editorial_workspace.sql','0004_editorial_generation.sql','0018_staff_media_library.sql'])sql.exec(readFileSync(new URL('../studio/migrations/'+file,import.meta.url),'utf8'));
 const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 const actors={};for(const role of ['owner','admin','author','reviewer']){actors[role]={id:role,role,status:'active',kind:'staff'};sql.prepare('INSERT INTO staff_accounts(id,issuer,subject,role,status,created_at) VALUES (?,?,?,?,?,?)').run(role,'issuer',role,role,'active',1)}
 const objects=new Map();let putCount=0;const bucket={async put(key,bytes,options){assert.match(key,/^private\/[a-f0-9-]{36}$/);assert.equal(options.onlyIf.etagDoesNotMatch,'*');if(objects.has(key))return null;putCount++;objects.set(key,new Uint8Array(bytes));return {key}},async get(key){const b=objects.get(key);return b?{size:b.byteLength,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}:null}};
 const site='https://admin.example.invalid',call=(path,actor,form=null,origin=site,storage=bucket)=>editorialRoute(new Request(site+path,form?{method:'POST',headers:{origin},body:form}:{}),DB,actor,1700000000,storage);
 const upload=(bytes=png,type='image/png')=>{const f=new FormData();f.set('image',new Blob([bytes],{type}),'private-original-name.png');for(const [k,v] of Object.entries({title:'Synthetic <img> title',alt:'A test image',caption:'Synthetic caption',credit:'Test author',rights:'Own work',permission:'yes'}))f.set(k,v);return f};
 assert.equal((await call('/studio/media',actors.owner,null,site,null)).status,503);
 for(const role of ['author','reviewer']){assert.equal((await call('/studio/media',actors[role])).status,403);assert.equal((await call('/studio/media',actors[role],upload())).status,403)}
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
 const page=await call('/studio/media?saved=1',actors.admin);const html=await page.text();assert.match(html,/Synthetic &lt;img&gt; title/);assert.doesNotMatch(html,/private-original-name/);assert.match(page.headers.get('content-security-policy'),/img-src 'self'/);
 const url='/studio/media/'+asset.id+'/image',image=await call(url,actors.admin);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.match(image.headers.get('cache-control'),/no-store/);assert.equal(image.headers.get('x-content-type-options'),'nosniff');assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
 assert.equal((await call(url,actors.author)).status,403);
 assert.equal((await call('/studio/media/not-an-id/image',actors.owner)).status,404);
 objects.set('private/'+asset.id,new Uint8Array(png.length));assert.equal((await call(url,actors.owner)).status,503);
 sql.prepare("UPDATE staff_accounts SET status='disabled' WHERE id='owner'").run();assert.equal((await call('/studio/media',actors.owner)).status,403);
 }finally{sql.close()}
});
