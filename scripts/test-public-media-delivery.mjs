import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {load} from './html-dom.mjs';
import sharp from 'sharp';
import {validatePublicSnapshot,publicPayloadHash,readActiveMedia} from '../publishing/public-catalogue.mjs';
import {mediaDigest} from '../publishing/media-format.mjs';
import {publicMediaDescriptors} from '../publishing/public-media-contract.mjs';
import {createPublicReader,readerOrigin,HEAD,BODY} from '../publishing/public-reader.mjs';

const now=1796600000,id='12345678-1234-4234-8234-123456789abc',rev='12345678-1234-4234-8234-123456789abd',rev2='12345678-1234-4234-8234-123456789abe',path='/education/media-fixture/';
const base={schema:'rr.public-article.v2',slug:'media-fixture',type:'education',title:'Image fixture',description:'A legal explanation',areas:['msme-law'],jurisdiction:'India',author:'Rule & Ratio',authorType:'Organization',reviewer:'Reviewer',reviewedAt:'2026-12-06',sources:[{title:'Act',url:'https://example.org/act',kind:'primary',pinpoint:'Section 1'}],body:'First paragraph.\n\n[[rr-public-inline:1]]\n\nSecond paragraph.\n\n[[rr-public-inline:2]]\n\nEnd.'};
const shell='<html><head>'+HEAD+'</head><body><main id="main">'+BODY+'</main></body></html>';
const inventory={paths:['/education/'],slugs:['legacy-article'],labels:{'/education/':'Legal Education','/areas-of-law/msme-law/':'MSME law'}};
async function fixture(){
 const image=async(variant,width,height,color)=>{
  const bytes=new Uint8Array(await sharp({create:{width,height,channels:3,background:color}}).webp().toBuffer()),sha256=await mediaDigest(bytes);
  return {bytes,d:{variant,sha256,bytes:bytes.length,mime:'image/webp',width,height,src:'/portal-media/'+variant+'-'+sha256+'.webp'}};
 };
 const full=await image('featured',800,400,'#345678'),thumb=await image('thumbnail',480,240,'#345678');
 const extra=await image('featured',300,200,'#654321'),meta={alt:'Reviewed <alt>',caption:'Caption & text',credit:'Credit <name>'};
 const payload={...base,featuredImage:{featured:full.d,thumbnail:thumb.d,...meta},inlineImages:[{image:full.d,...meta},{image:extra.d,...meta}]};
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');sql.exec(readFileSync(new URL('../publishing/migrations/0001_public_catalogue.sql',import.meta.url),'utf8'));
 const db={prepare:q=>({bind:(...args)=>({first:async()=>sql.prepare(q).get(...args)??null})})};
 const map=new Map([full,thumb,extra].map(o=>['derivatives/'+o.d.variant+'-'+o.d.sha256+'.webp',o.bytes]));
 let reads=0,assets=0;
 const env={READER_MODE:'staging',READER_ORIGIN:readerOrigin,PUBLIC_CONTENT:db,PUBLIC_MEDIA:{async get(k){reads++;const b=map.get(k);return b?{size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}:null}},ASSETS:{async fetch(){assets++;return new Response('static')}}};
 const reader=createPublicReader({shell,inventory}),get=(p,options)=>reader.fetch(new Request(readerOrigin+p,options),env);
 const reserve=()=>sql.prepare("INSERT INTO public_routes(id,slug,kind,path,origin,status,created_at,updated_at) VALUES (?,?,?,?,'portal','reserved',?,?)").run(id,base.slug,base.type,path,now,now);
 const insert=async(p=payload,r=rev)=>{const raw=JSON.stringify(p);sql.prepare('INSERT INTO public_revisions(route_id,id,created_at,payload_json,payload_sha256) VALUES (?,?,?,?,?)').run(id,r,now,raw,await publicPayloadHash(raw))};
 const activate=(r=rev)=>sql.prepare("UPDATE public_routes SET status='published',active_revision=?,generation=generation+1,first_published_at=coalesce(first_published_at,?),updated_at=updated_at+1 WHERE id=?").run(r,now+1,id);
 const withdraw=()=>sql.prepare("UPDATE public_routes SET status='withdrawn',active_revision=NULL,generation=generation+1,updated_at=updated_at+1 WHERE id=?").run(id);
 return {sql,db,env,payload,full,thumb,extra,map,reader,get,reserve,insert,activate,withdraw,counts:()=>({reads,assets})};
}
test('v2 accepts only exact public descriptors and consecutive standalone media markers',async()=>{
 const f=await fixture();try{
  assert.equal(validatePublicSnapshot(f.payload),f.payload);assert.equal(publicMediaDescriptors(f.payload).length,3);
  for(const patch of [
   {schema:'rr.public-article.v1'}, {featuredImage:undefined,inlineImages:undefined},
   {body:'[[rr-public-inline:2]]\n\n[[rr-public-inline:1]]'},
   {body:'\x60\x60\x60\n\n[[rr-public-inline:1]]\n\n[[rr-public-inline:2]]\n\n\x60\x60\x60'},
   {body:'[[rr-inline-image:private]]'}, {body:'![image](https://example.org/a.png)'},
   {body:'[[rr-public-inline:1]]\n\n[[rr-public-inline:2]]\n\n<script>alert(1)</script>'},
   {featuredImage:{...f.payload.featuredImage,rights:'private'}},
   {inlineImages:[{...f.payload.inlineImages[0],image:{...f.full.d,src:'https://evil.invalid/image.webp'}},f.payload.inlineImages[1]]},
   {inlineImages:[{...f.payload.inlineImages[0],image:{...f.full.d,width:799}},f.payload.inlineImages[1]]}
  ])assert.throws(()=>validatePublicSnapshot({...f.payload,...patch}));
 }finally{f.sql.close()}
});
test('figures render in their exact reviewed placements, metadata escaped and no private marker exposed',async()=>{
 const f=await fixture();try{
  f.reserve();await f.insert();f.activate();const r=await f.get(path),$=load(await r.text());
  assert.equal(r.status,200);assert.equal($('.article-featured-image img').attr('src'),f.full.d.src);
  assert.deepEqual($('.article-body').children().toArray().map(n=>n.localName),['p','figure','p','figure','p']);
  assert.deepEqual($('.article-inline-image img').toArray().map(n=>$(n).attr('src')),[f.full.d.src,f.extra.d.src]);
  assert.equal($('.article-featured-image img').attr('alt'),'Reviewed <alt>');assert.equal($('.article-inline-image .publication-image-credit').first().text(),'Image: Credit <name>');
  assert.equal($('meta[property="og:image"]').attr('content'),readerOrigin+f.full.d.src);assert.doesNotMatch($.html(),/rr-public-inline:/);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM public_revision_media').get().n,3);
  assert.throws(()=>f.sql.prepare("DELETE FROM public_revision_media").run(),/retained/);
  assert.throws(()=>f.sql.prepare("INSERT INTO public_revision_media VALUES (?,?,?,?)").run(id,rev,'featured','f'.repeat(64)),/Invalid public media index/);
 }finally{f.sql.close()}
});
test('only an active publication can authorize exact derivative reads; withdrawn and historical media return 404',async()=>{
 const f=await fixture();try{
  f.reserve();await f.insert();
  assert.equal(await readActiveMedia(f.db,'featured',f.full.d.sha256),null);
  assert.equal((await f.get(f.full.d.src)).status,404);assert.equal(f.counts().reads,0);
  f.activate();const r=await f.get(f.full.d.src);
  assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/webp');assert.equal(r.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),f.full.bytes);
  const h=await f.get(f.thumb.d.src,{method:'HEAD'});assert.equal(h.status,200);assert.equal(await h.text(),'');
  await f.insert({...base,schema:'rr.public-article.v1',body:'Text only.'},rev2);f.activate(rev2);
  assert.equal((await f.get(f.full.d.src)).status,404);f.activate(rev);f.withdraw();
  assert.equal((await f.get(f.extra.d.src)).status,404);assert.equal(f.counts().assets,0);
  assert.equal((await f.get('/portal-media/private/original.png')).status,404);
 }finally{f.sql.close()}
});
test('missing/corrupt derivatives fail closed and withdrawal during object read prevents response',async()=>{
 const f=await fixture();try{
  f.reserve();await f.insert();f.activate();
  const key='derivatives/featured-'+f.full.d.sha256+'.webp';
  f.map.delete(key);assert.equal((await f.get(f.full.d.src)).status,503);
  const corrupt=f.full.bytes.slice();corrupt[24]^=1;f.map.set(key,corrupt);
  assert.equal((await f.get(f.full.d.src)).status,503);
  f.map.set(key,f.full.bytes);
  const original=f.env.PUBLIC_MEDIA.get.bind(f.env.PUBLIC_MEDIA);
  f.env.PUBLIC_MEDIA.get=async k=>{const o=await original(k);f.withdraw();return o};
  assert.equal((await f.get(f.full.d.src)).status,404);
  assert.equal(f.counts().assets,0);
 }finally{f.sql.close()}
});
