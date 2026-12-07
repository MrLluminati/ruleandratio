import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {articlePath,validatePublicSnapshot,publicPayloadHash,readPublishedArticle} from '../publishing/public-catalogue.mjs';

const id='12345678-1234-4234-8234-123456789abc',rev='12345678-1234-4234-8234-123456789abd',rev2='12345678-1234-4234-8234-123456789abe',other='22345678-1234-4234-8234-123456789abc';
const now=1796600000,path='/education/ordinary-article/';
const payload={schema:'rr.public-article.v1',slug:'ordinary-article',type:'education',title:'Ordinary article',description:'A legal explanation',areas:['msme-law'],jurisdiction:'India',author:'Rule & Ratio',authorType:'Organization',reviewer:'Legal reviewer',reviewedAt:'2026-12-06',sources:[{title:'Act',url:'https://example.org/act',kind:'primary',pinpoint:'Section 1'}],body:'## Explanation\n\nText.'};
const migration=readFileSync(new URL('../publishing/migrations/0001_public_catalogue.sql',import.meta.url),'utf8');
function dbFixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;');sql.exec(migration);
 const db={prepare:q=>({bind:(...args)=>({first:async()=>sql.prepare(q).get(...args)??null})})};
 const reserve=(routeId=id,slug=payload.slug,kind='education',origin='portal')=>sql.prepare('INSERT INTO public_routes(id,slug,kind,path,origin,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(routeId,slug,kind,articlePath(kind,slug),origin,origin==='portal'?'reserved':'legacy',now,now);
 const insert=async(routeId,revision,p=payload,hash=null)=>{const raw=JSON.stringify(p);return sql.prepare('INSERT INTO public_revisions(route_id,id,created_at,payload_json,payload_sha256) VALUES (?,?,?,?,?)').run(routeId,revision,now,raw,hash??await publicPayloadHash(raw))};
 const activate=(routeId,revision,generation,stamp)=>sql.prepare("UPDATE public_routes SET status='published',active_revision=?,generation=generation+1,updated_at=?,first_published_at=coalesce(first_published_at,?) WHERE id=? AND generation=?").run(revision,stamp,stamp,routeId,generation);
 return {sql,db,reserve,insert,activate};
}
test('route reservations and public-only payload validation',()=>{
 assert.equal(articlePath('statute','msmed-act'),'/bare-acts/acts/msmed-act/');
 assert.throws(()=>articlePath('news','digests'));
 assert.throws(()=>articlePath('education','../private'));
 assert.equal(validatePublicSnapshot(payload),payload);
 for(const patch of [
  {draft:true},{reviewEvidence:'PRIVATE'},{featuredMedia:{id:'private'}},{slug:'rr-test-article'},{type:'news'},{reviewedAt:'2026-02-30'},
  {sources:[{...payload.sources[0],pinpoint:undefined}]},{sources:[{...payload.sources[0],url:'javascript:alert(1)'}]},
  {sources:[{...payload.sources[0],internalNote:'PRIVATE'}]},{seo:{canonical:'https://evil.invalid'}},
  {body:'[[rr-inline-image:private]]'},{body:'[[rr-public-inline:1]]'},{body:'<script>alert(1)</script>'},{body:'![image](https://example.org/photo.png)'}
 ])assert.throws(()=>validatePublicSnapshot({...payload,...patch}),/Invalid public article snapshot/);
});
test('only active public snapshots are readable; revisions and routes are retained',async()=>{
 const {sql,db,reserve,insert,activate}=dbFixture();
 try{
  reserve();reserve(other,'legacy-article','research','legacy-static');
  assert.equal(await readPublishedArticle(db,path),null);
  assert.equal(await readPublishedArticle(db,'/research/legacy-article/'),null);
  assert.throws(()=>reserve(rev2,'legacy-article','education'),/reservation|UNIQUE/);
  await assert.rejects(insert(other,rev,{...payload,slug:'legacy-article',type:'research'}),/Invalid public revision binding/);
  await insert(id,rev);
  assert.equal(await readPublishedArticle(db,path),null);
  assert.throws(()=>activate(id,rev2,0,now+1),/Invalid public route transition|FOREIGN KEY/);
  assert.equal(activate(id,rev,0,now+1).changes,1);
  const first=await readPublishedArticle(db,path);assert.equal(first.payload.body,payload.body);assert.equal(first.publishedAt,now+1);
  await insert(id,rev2,{...payload,body:'Revised text.'});
  assert.equal((await readPublishedArticle(db,path)).payload.body,payload.body);
  assert.equal(activate(id,rev2,1,now+2).changes,1);
  assert.equal(activate(id,rev,1,now+3).changes,0);
  const revised=await readPublishedArticle(db,path);assert.equal(revised.payload.body,'Revised text.');assert.equal(revised.publishedAt,first.publishedAt);
  assert.throws(()=>sql.prepare('UPDATE public_revisions SET payload_json=? WHERE id=?').run('{}',rev),/immutable/);
  assert.throws(()=>sql.prepare('DELETE FROM public_revisions WHERE id=?').run(rev),/retained/);
  assert.throws(()=>sql.prepare('DELETE FROM public_routes WHERE id=?').run(id),/retained/);
  assert.throws(()=>sql.prepare("UPDATE public_routes SET slug='renamed',generation=generation+1 WHERE id=?").run(id),/transition|CHECK/);
  sql.prepare("UPDATE public_routes SET status='withdrawn',active_revision=NULL,generation=generation+1,updated_at=? WHERE id=?").run(now+3,id);
  assert.equal(await readPublishedArticle(db,path),null);
  assert.equal(activate(id,rev,3,now+4).changes,1);
  assert.equal((await readPublishedArticle(db,path)).payload.body,payload.body);
  assert.equal(await readPublishedArticle(db,"/education/ordinary-article/' OR 1=1 --"),null);
 }finally{sql.close()}
});
test('corrupt or non-public-shaped active snapshots fail closed rather than return stale content',async()=>{
 for(const [p,hash] of [[payload,'a'.repeat(64)],[{...payload,privateReview:'PRIVATE'},null]]){
  const {sql,db,reserve,insert,activate}=dbFixture();
  try{reserve();await insert(id,rev,p,hash);activate(id,rev,0,now+1);await assert.rejects(readPublishedArticle(db,path),/integrity check failed/)}finally{sql.close()}
 }
});
