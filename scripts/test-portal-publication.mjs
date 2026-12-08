import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {stringify} from 'yaml';
import {inspectDraft,loadPortalApproval,assertPortalApprovalCurrent} from '../studio/editorial-workspace.mjs';
import {preparePortalSnapshot,assemblePortalSnapshot,preflightPortalSnapshot} from '../studio/portal-publication.mjs';
import {publicPayloadHash} from '../publishing/public-catalogue.mjs';
import {mediaDigest} from '../publishing/media-format.mjs';

const now=1796600000,id='12345678-1234-4234-8234-123456789abc',rid='12345678-1234-4234-8234-123456789abd',assetId='12345678-1234-4234-8234-123456789abe';
const actor={id:'owner',role:'owner',kind:'staff',status:'active'};
const plan=['Primary-source authenticity','Legal accuracy','Current law and jurisdiction','Rights, privacy and reporting restrictions','Publication copy','Internal references','Provision or topic scope','Practical guidance and authorities'];
const data={title:'Publication example',description:'Reviewed explanation',slug:'portal-example',type:'education',areas:['msme-law'],jurisdiction:'India',author:'Public author',authorType:'Person',draft:true,sources:[{title:'Act',url:'https://example.org/act',kind:'primary',pinpoint:'Section 1'}],seo:{title:'Public SEO title'}};
const metadata={title:'PRIVATE image name',alt:'Accessible image',caption:'Image caption',credit:'Public credit',rights:'PRIVATE rights evidence'};
function adapter(sql){
 return {
  prepare(query){
   return {
    bind(...args){
     return {
      first:async()=>sql.prepare(query).get(...args)??null,
      all:async()=>({results:sql.prepare(query).all(...args)})
     };
    }
   };
  }
 };
}
function migrate(sql,folder,names){sql.exec('PRAGMA foreign_keys=ON');for(const n of names)sql.exec(readFileSync(new URL('../'+folder+'/migrations/'+n,import.meta.url),'utf8'))}
async function fixture({media=false,scope='public-release',patch={}}={}){
 const sql=new DatabaseSync(':memory:'),pub=new DatabaseSync(':memory:');
 migrate(sql,'studio',['0001_identity_and_editorial.sql','0003_editorial_workspace.sql','0004_editorial_generation.sql','0007_current_review.sql','0014_publication_release_contract.sql','0018_staff_media_library.sql','0020_staff_media_metadata.sql']);
 migrate(pub,'publishing',['0001_public_catalogue.sql','0002_public_media_budget.sql']);
 for(const [staff,role] of [['owner','owner'],['reviewer','reviewer'],['author','author']])sql.prepare("INSERT INTO staff_accounts(id,issuer,subject,role,status,created_at) VALUES (?,'issuer',?,?,'active',?)").run(staff,staff,role,now-1);
 let draftData={...data,...patch},body='## Heading\n\nReviewed text.',original=null,source=null;
 if(media){
  original=new Uint8Array(await sharp({create:{width:800,height:400,channels:3,background:'#345678'}}).png().toBuffer());
  source={id:assetId,sha256:await mediaDigest(original),version:1,mime:'image/png',bytes:original.length,width:800,height:400,...metadata};
  sql.prepare("INSERT INTO staff_media_assets(id,sha256,mime,bytes,width,height,title,alt_text,caption,credit,rights_note,uploaded_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'owner',?)").run(assetId,source.sha256,source.mime,source.bytes,source.width,source.height,metadata.title,metadata.alt,metadata.caption,metadata.credit,metadata.rights,now-1);
  sql.prepare("INSERT INTO staff_media_metadata VALUES (?,1,?,?,?,?,?,'owner',?)").run(assetId,metadata.title,metadata.alt,metadata.caption,metadata.credit,metadata.rights,now-1);
  const binding={id:assetId,sha256:source.sha256,version:1};draftData={...draftData,featuredMedia:binding,inlineMedia:[binding]};
  body+='\n\n[[rr-inline-image:'+assetId+':1]]\n\nText.\n\n[[rr-inline-image:'+assetId+':1]]\n';
 }
 const raw='---\n'+stringify(draftData)+'---\n'+body,draft=await inspectDraft('article',raw),planJson=JSON.stringify(plan),planHash=await publicPayloadHash(planJson);
 const evidence={reviewerName:'Public reviewer',summary:'PRIVATE review summary',selfReview:false,releaseScope:scope,checks:plan.map(label=>({label,note:'PRIVATE checklist'})),sources:draft.sources.map(s=>({key:s.key,note:'PRIVATE source evidence'}))};
 if(media){evidence.featuredMedia={...draftData.featuredMedia,note:'PRIVATE featured evidence'};evidence.inlineMedia=[1,2].map(occurrence=>({occurrence,...source,note:'PRIVATE placement evidence'}))}
 sql.prepare("INSERT INTO editorial_documents(id,kind,status,current_revision_hash,created_at,updated_at,title,review_plan_json,review_plan_hash,generation,last_editor_id) VALUES (?,'article','approved',?,?,?,?,?,?,3,'author')").run(id,draft.hash,now-1,now,draftData.title,planJson,planHash);
 sql.prepare("INSERT INTO editorial_revisions VALUES (?,?,?,'author',?)").run(id,draft.hash,raw,now-1);
 sql.prepare("INSERT INTO editorial_reviews VALUES (?,?,?,'reviewer','approved',?,?,?)").run(rid,id,draft.hash,JSON.stringify(evidence),planHash,now);
 sql.prepare("UPDATE editorial_documents SET current_review_id=? WHERE id=?").run(rid,id);
 const staffDb=adapter(sql),publicDb=adapter(pub),expected={revisionHash:draft.hash,planHash,reviewId:rid,generation:3};
 const args={staffDb,actor,documentId:id,expected,now,publicDb};
 return {sql,pub,raw,source,original,args,expected,staffDb,close:()=>{sql.close();pub.close()}};
}
test('current exact public approval produces allowlisted text-only snapshot without activation or private evidence',async()=>{
 const f=await fixture();try{
  const result=await preparePortalSnapshot(f.args);
  assert.equal(result.payload.schema,'rr.public-article.v1');assert.equal(result.payload.reviewer,'Public reviewer');assert.equal(result.payload.body,'## Heading\n\nReviewed text.');
  assert.equal(result.payloadSha256,await publicPayloadHash(result.payloadJson));assert.doesNotMatch(result.payloadJson,/PRIVATE|reviewId|revisionHash|draft":true/);
  assert.equal(f.pub.prepare('SELECT count(*) AS n FROM public_routes').get().n,0);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM editorial_release_identities').get().n,0);
  assert.equal(f.sql.prepare('SELECT status FROM editorial_documents').get().status,'approved');
 }finally{f.close()}
});
test('non-admin, stale generation, disabled reviewer and non-public approval are rejected',async()=>{
 for(const scenario of ['author','generation','reviewer','restricted','premium-release','legacy','unsupported']){
  const f=await fixture({scope:['restricted','premium-release'].includes(scenario)?scenario:'public-release',patch:scenario==='unsupported'?{internalNote:'PRIVATE'}:{}});try{
   const args={...f.args};
   if(scenario==='author')args.actor={...actor,id:'author',role:'author'};
   if(scenario==='generation')args.expected={...f.expected,generation:2};
   if(scenario==='reviewer')f.sql.exec("UPDATE staff_accounts SET status='disabled' WHERE id='reviewer'");
   if(scenario==='legacy')f.sql.prepare("INSERT INTO editorial_release_identities VALUES (?,'rr-legacy','portal-example','public','/education/portal-example/')").run(id);
   await assert.rejects(preparePortalSnapshot(args));assert.equal(f.pub.prepare('SELECT count(*) AS n FROM public_routes').get().n,0);
  }finally{f.close()}
 }
});
test('approval is rechecked against exact evidence, reviewer, actor and document state',async()=>{
 const f=await fixture();try{
  const a=await loadPortalApproval(f.staffDb,actor,id,f.expected,now);
  assert.equal(await assertPortalApprovalCurrent(f.staffDb,actor,a.binding),true);
  f.sql.exec("UPDATE editorial_documents SET status='draft',generation=4,current_review_id=NULL");
  await assert.rejects(assertPortalApprovalCurrent(f.staffDb,actor,a.binding),/approval changed/);
 }finally{f.close()}
});
test('featured and repeated inline placements reuse exact processed source and strip all private evidence',async()=>{
 const f=await fixture({media:true});try{
  const map=new Map();let transforms=0,originalReads=0;
  const privateBucket={async get(k){assert.equal(k,'private/'+assetId);originalReads++;return {size:f.original.length,arrayBuffer:async()=>f.original.buffer.slice(f.original.byteOffset,f.original.byteOffset+f.original.byteLength)}}};
  const derivativeBucket={async put(k,b,opts){assert.equal(opts.onlyIf.get('If-None-Match'),'*');if(map.has(k))return null;map.set(k,Uint8Array.from(b));return {}},async get(k){const b=map.get(k);return b?{size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}:null}};
  const images={input(input){return {transform(options){return {async output(o){transforms++;const b=await sharp(Buffer.from(await new Response(input).arrayBuffer())).resize({width:options.width,height:options.height,fit:'inside',withoutEnlargement:true}).webp({quality:o.quality}).toBuffer();return {response:()=>new Response(b,{headers:{'Content-Type':'image/webp'}})}}}}}},async info(input){const m=await sharp(Buffer.from(await new Response(input).arrayBuffer())).metadata();return {width:m.width,height:m.height}}};
  const result=await preparePortalSnapshot({...f.args,privateBucket,derivativeBucket,images,accountStorage:async()=>({state:'available',bytes:0,infrequentBytes:0})});
  assert.equal(transforms,2);assert.equal(originalReads,1);assert.equal(map.size,2);
  assert.equal(result.payload.schema,'rr.public-article.v2');assert.equal(result.payload.inlineImages.length,2);
  assert.deepEqual(result.payload.inlineImages[0].image,result.payload.featuredImage.featured);assert.deepEqual(result.payload.inlineImages[1].image,result.payload.featuredImage.featured);
  assert.match(result.payload.body,/\[\[rr-public-inline:1\]\][\s\S]*\[\[rr-public-inline:2\]\]/);
  assert.doesNotMatch(result.payloadJson,/PRIVATE|rr-inline-image:|12345678-1234-4234/);
  assert.equal(f.pub.prepare('SELECT count(*) AS n FROM public_routes').get().n,0);
  const approval=await loadPortalApproval(f.staffDb,actor,id,f.expected,now);
  assert.throws(()=>assemblePortalSnapshot(approval,new Map()),/inventory/);
  assert.doesNotThrow(()=>preflightPortalSnapshot(approval));
 }finally{f.close()}
});
