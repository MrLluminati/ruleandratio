import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './html-dom.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createPublicReader,HEAD,BODY,readerOrigin} from '../publishing/public-reader.mjs';
import {publicPayloadHash} from '../publishing/public-catalogue.mjs';
const route='/education/ordinary-article/',id='12345678-1234-4234-8234-123456789abc',revision='12345678-1234-4234-8234-123456789abd',now=1796500000;
const shell='<!doctype html><html><head>'+HEAD+'</head><body><header class="site-header">Rule &amp; Ratio</header><main id="main">'+BODY+'</main><footer class="site-footer"></footer></body></html>';
const inventory={paths:['/','/education/','/education/static-article/','/areas-of-law/msme-law/','/bare-acts/acts/msmed-act/','/bare-acts/acts/msmed-act/provisions/section-1/'],slugs:['static-article','private-draft','acts'],labels:{'/education/':'Legal Education','/areas-of-law/msme-law/':'MSME law','/bare-acts/acts/msmed-act/':'MSMED Act','/bare-acts/acts/msmed-act/provisions/section-1/':'Section 1'}};
const payload={schema:'rr.public-article.v1',slug:'ordinary-article',type:'education',title:'Legal <em>title</em> & details',description:'A "reviewed" legal explanation',areas:['msme-law'],jurisdiction:'India',author:'Rule & Ratio',authorType:'Organization',reviewer:'Legal reviewer',reviewedAt:'2026-12-01',sources:[{title:'Act <reference>',url:'https://example.org/act?a=1&b=2',kind:'primary',pinpoint:'Section 1'}],statuteRefs:[{act:'msmed-act',provision:'section-1'}],seo:{title:'SEO title',description:'SEO description',socialTitle:'Social title'},body:'## Explanation\n\n**Reviewed text.**\n\n## Explanation\n\n[Authority](https://example.org/act) and [unsafe](javascript:alert(1)).'};
function setup(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');sql.exec(readFileSync(new URL('../publishing/migrations/0001_public_catalogue.sql',import.meta.url),'utf8'));
 const reader=createPublicReader({shell,inventory});let queries=0,assets=0;
 const env={READER_MODE:'staging',READER_ORIGIN:readerOrigin,PUBLIC_CONTENT:{prepare(q){queries++;return {bind:(...args)=>({first:async()=>sql.prepare(q).get(...args)??null})}}},ASSETS:{fetch:async r=>{assets++;return new Response('static:'+new URL(r.url).pathname,{status:200,headers:{'Content-Type':'text/html'}})}}};
 const get=(path,options)=>reader.fetch(new Request(readerOrigin+path,options),env);
 const reserve=()=>sql.prepare("INSERT INTO public_routes(id,slug,kind,path,origin,status,created_at,updated_at) VALUES (?,?,?,?,'portal','reserved',?,?)").run(id,payload.slug,payload.type,route,now,now);
 const publish=async(p=payload,hash)=>{reserve();const raw=JSON.stringify(p);sql.prepare('INSERT INTO public_revisions(route_id,id,created_at,payload_json,payload_sha256) VALUES (?,?,?,?,?)').run(id,revision,now,raw,hash??await publicPayloadHash(raw));sql.prepare("UPDATE public_routes SET status='published',active_revision=?,generation=1,first_published_at=?,updated_at=? WHERE id=?").run(revision,now+1,now+1,id)};
 return {sql,reader,env,get,reserve,publish,counts:()=>({queries,assets})};
}
test('dynamic article is server-rendered safely in the site shell',async()=>{
 const f=setup();
 try{
  await f.publish();const r=await f.get(route),$=load(await r.text());
  assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('X-Robots-Tag'),'noindex, nofollow');
  assert.equal($('title').text(),'SEO title | Rule & Ratio');assert.equal($('h1').text(),payload.title);assert.equal($('h1 em').length,0);
  assert.equal($('meta[name="description"]').attr('content'),'SEO description');assert.equal($('meta[name="robots"]').attr('content'),'noindex, nofollow');
  assert.equal($('.site-header').length,1);assert.equal($('.article-body strong').text(),'Reviewed text.');assert.equal($('.article-body a').length,1);
  assert.equal($('.article-body h2').eq(0).attr('id'),'rr-heading-explanation');assert.equal($('.article-body h2').eq(1).attr('id'),'rr-heading-explanation-2');assert.equal($('.article-toc a').length,3);
  assert.equal($('#sources a').attr('href'),payload.sources[0].url);assert.equal($('#sources a').text(),payload.sources[0].title);
  assert.equal($('.reference-list a').attr('href'),'/bare-acts/acts/msmed-act/provisions/section-1/');
  assert.equal($('.article-topics a').text(),'MSME law');assert.equal($('link[rel="canonical"]').length,0);
  const redirect=await f.get(route.slice(0,-1)+'?ref=1');assert.equal(redirect.status,308);assert.equal(redirect.headers.get('Location'),route+'?ref=1');
  const head=await f.get(route,{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
  assert.equal(f.counts().assets,0);
 }finally{f.sql.close()}
});
test('legacy assets retain priority, reserved slugs cannot become dynamic routes',async()=>{
 const f=setup();try{
  for(const p of ['/','/education/','/education/static-article/','/education/static-article','/tools/example/'])assert.equal((await f.get(p)).status,200);
  for(const p of ['/research/static-article/','/education/private-draft/','/bare-acts/acts/'])assert.equal((await f.get(p)).status,404);
  assert.deepEqual(f.counts(),{queries:0,assets:5});
  assert.equal((await f.get(route,{method:'POST'})).status,405);
  const production=await f.reader.fetch(new Request('https://ruleandratio.in'+route),f.env);assert.equal(production.status,421);
  f.env.READER_MODE='production';assert.equal((await f.get(route)).status,421);
  assert.deepEqual(f.counts(),{queries:0,assets:5});
 }finally{f.sql.close()}
});
test('missing, reserved and withdrawn content does not fall back to a stale asset',async()=>{
 for(const state of ['missing','reserved','withdrawn']){
  const f=setup();try{
   if(state==='reserved')f.reserve();
   if(state==='withdrawn'){await f.publish();f.sql.prepare("UPDATE public_routes SET status='withdrawn',active_revision=NULL,generation=2,updated_at=? WHERE id=?").run(now+2,id)}
   const r=await f.get(route);assert.equal(r.status,404);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.doesNotMatch(await r.text(),/Reviewed text/);assert.equal(f.counts().assets,0);
  }finally{f.sql.close()}
 }
});
test('invalid public payload, missing references or database failure are generic 503 responses',async()=>{
 for(const scenario of ['hash','reference','html','db']){
  const f=setup();try{
   if(scenario==='db')f.env.PUBLIC_CONTENT={prepare(){throw Error('PRIVATE diagnostic text')}};
   else if(scenario==='hash')await f.publish(payload,'f'.repeat(64));
   else if(scenario==='reference')await f.publish({...payload,statuteRefs:[{act:'unknown-act'}]});
   else await f.publish({...payload,body:'<script>alert(1)</script>'});
   const r=await f.get(route);assert.equal(r.status,503);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.doesNotMatch(await r.text(),/PRIVATE|alert\(1\)|Reviewed text/);assert.equal(f.counts().assets,0);
  }finally{f.sql.close()}
 }
});
