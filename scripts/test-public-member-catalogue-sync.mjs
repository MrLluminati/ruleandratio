import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {sha,parseLocalConfig} from './public-release-bridge.mjs';
import {memberConfig,receiptBinding,catalogueRecord,insertSQL,existingState,completeCatalogueSync} from './public-member-catalogue-sync.mjs';
const doc='11111111-1111-1111-1111-111111111111',id='22222222-2222-2222-2222-222222222222',deployment={id:'33333333-3333-3333-3333-333333333333'},commit='a'.repeat(40),artifact='b'.repeat(64),html='c'.repeat(64),proof='d'.repeat(64);
const m={documentId:doc,releaseId:id,contentKey:'rr-'+doc,title:'Reviewed legal note',slug:'reviewed-note',kind:'article',target:'public',publicPath:'/education/reviewed-note/',artifactSha256:artifact,preparedAt:1700000000};
const manifest=Buffer.from(JSON.stringify(m)),r={schema:'rr.public-deployment-receipt.v1',state:'observed-deployed',releaseId:id,contractSha256:sha(manifest),artifactSha256:artifact,publicPath:m.publicPath,project:'ruleandratio',mergeCommit:commit,deployment,htmlSha256:html,proofSha256:proof,observedAt:'2023-11-15T00:00:00Z'};
const raw=JSON.stringify(r),receipt={receipt_json:raw,receipt_sha256:sha(Buffer.from(raw)),release_id:id,deployment_id:deployment.id,merge_commit:commit,observed_at:Math.floor(Date.parse(r.observedAt)/1000)};
const record=catalogueRecord(m,receipt.receipt_sha256,deployment,commit,{htmlSha256:html,proofSha256:proof},receipt.observed_at);
test('receipt must be bound to exact release and validated current public metadata',()=>{
 assert.deepEqual(receiptBinding(m,manifest,receipt),r);
 for(const patch of [{receipt_sha256:'0'.repeat(64)},{release_id:doc},{merge_commit:'0'.repeat(40)},{deployment_id:doc},{observed_at:0}])assert.throws(()=>receiptBinding(m,manifest,{...receipt,...patch}));
 assert.throws(()=>receiptBinding({...m,artifactSha256:proof},manifest,receipt));
 for(const patch of [{target:'premium'},{slug:'rr-test-example'},{slug:'editorial-workflow-test'},{publicPath:'//evil.example/'},{contentKey:'other'},{title:'x'.repeat(301)}])assert.throws(()=>catalogueRecord({...m,...patch},receipt.receipt_sha256,deployment,commit,{htmlSha256:html,proofSha256:proof},receipt.observed_at));
 assert.deepEqual(Object.keys(record).sort(),['content_key','title','kind','public_path','artifact_sha256','deployment_commit','deployment_id','html_sha256','proof_sha256','staff_receipt_sha256','observed_at'].sort());
});
test('member database target is pinned, not staff or arbitrary production',()=>{
 const config={name:'rr-members-staging',vars:{APP_MODE:'member',APP_ORIGIN:'https://account-staging.ruleandratio.in',PUBLIC_SITE_ORIGIN:'https://ruleandratio.in'},d1_databases:[{binding:'DB',database_name:'rr-members-staging',database_id:'76ee8d45-b917-4b2b-81ac-acceb7c1b1b1'}]};
 assert.doesNotThrow(()=>memberConfig(config));
 assert.throws(()=>memberConfig({...config,name:'rr-staff-staging'}));
 assert.throws(()=>memberConfig({...config,d1_databases:[{...config.d1_databases[0],database_id:doc}]}));
});
test('atomic initial insertion preserves bookmarks, collections and premium bodies; duplicates fail closed',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  for(const f of ['0001_identity_and_editorial.sql','0005_member_workspace.sql','0016_member_public_catalogue_sync.sql'])db.exec(readFileSync(new URL('../studio/migrations/'+f,import.meta.url),'utf8'));
  db.exec("INSERT INTO member_profiles(id,issuer,subject,created_at) VALUES ('member','issuer','member',1); INSERT INTO member_content_catalog VALUES ('private-note','Private note','research','premium',NULL,'published'); INSERT INTO member_premium_content VALUES ('private-note','SECRET'); INSERT INTO member_collections VALUES ('folder','member','Research',1)");
  assert.equal(existingState(record,[]),'new');
  assert.equal(db.prepare(insertSQL(record)).get().content_key,record.content_key);
  const current=()=>db.prepare("SELECT c.*,s.content_key AS managed_key,s.public_path AS managed_path,s.title AS managed_title,s.kind AS managed_kind,s.artifact_sha256,EXISTS(SELECT 1 FROM member_premium_content p WHERE p.content_key=c.content_key) AS has_premium FROM member_content_catalog c LEFT JOIN member_public_catalogue_sync s ON s.content_key=c.content_key WHERE c.content_key=?").get(record.content_key);
  assert.equal(existingState(record,[current()]),'already-synced');
  assert.equal(current().access_level,'public');
  assert.equal(current().status,'published');
  db.prepare('INSERT INTO member_bookmarks VALUES (?,?,?)').run('member',record.content_key,1);
  db.prepare('INSERT INTO member_collection_items VALUES (?,?,?,?)').run('folder','member',record.content_key,1);
  for(const patch of [{},{content_key:'another-key'},{content_key:'private-note',public_path:'/education/other/'},{public_path:'/education/different/'}])assert.throws(()=>db.prepare(insertSQL({...record,...patch})).get());
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_content_catalog').get().n,2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_bookmarks').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_collection_items').get().n,1);
  assert.equal(db.prepare("SELECT body_markdown FROM member_premium_content WHERE content_key='private-note'").get().body_markdown,'SECRET');
  assert.throws(()=>db.exec("UPDATE member_public_catalogue_sync SET title='Changed'"));
  assert.throws(()=>db.exec("DELETE FROM member_public_catalogue_sync"));
  db.prepare("UPDATE member_content_catalog SET status='withdrawn' WHERE content_key=?").run(record.content_key);
  assert.throws(()=>existingState(record,[current()]));
  assert.throws(()=>db.prepare(insertSQL(record)).get());
  assert.throws(()=>existingState(record,[{...current(),status:'published',managed_key:null}]));
 }finally{db.close()}
});

test('Windows UTF-8 BOM in local configuration is accepted without relaxing database identity checks',()=>{
 const config={name:'rr-members-staging',vars:{APP_MODE:'member',APP_ORIGIN:'https://account-staging.ruleandratio.in',PUBLIC_SITE_ORIGIN:'https://ruleandratio.in'},d1_databases:[{binding:'DB',database_name:'rr-members-staging',database_id:'76ee8d45-b917-4b2b-81ac-acceb7c1b1b1'}]};
 const raw=JSON.stringify(config);
 assert.deepEqual(parseLocalConfig('\uFEFF'+raw),config);
 assert.deepEqual(parseLocalConfig(raw),config);
 assert.doesNotThrow(()=>memberConfig(parseLocalConfig('\uFEFF'+raw)));
 assert.throws(()=>memberConfig(parseLocalConfig('\uFEFF'+JSON.stringify({...config,name:'wrong'}))));
 assert.throws(()=>parseLocalConfig('\uFEFF{bad json}'));
});

import {inlineReceiptBinding,inlineCatalogueRelease,verifyInlineCatalogueLive} from './inline-member-catalogue.mjs';
import {stringify} from 'yaml';

function inlineFixture(){
 const m={schema:'rr.inline-media-preparation.v1',state:'private-preparation-only',releaseId:id,documentId:doc,contentKey:'rr-'+doc,revisionSha256:sha('reviewed revision'),reviewId:doc,slug:'reviewed-inline-note',destination:'src/content/articles/reviewed-inline-note.md',publicPath:'/education/reviewed-inline-note/',target:'public',preparedAt:1700000000,placements:[{},{}]};
 const raw=Buffer.from(JSON.stringify(m)),images=[Buffer.from('fixture media 1'),Buffer.from('fixture media 2')];
 const refs=images.map(data=>({image:{src:'/media/featured-'+sha(data)+'.webp',sha256:sha(data),width:80,height:40},alt:'Alt',caption:'Caption',credit:'Credit'}));
 const article=Buffer.from('---\n'+stringify({title:'Reviewed inline note',draft:false,slug:m.slug,type:'education',inlineImages:refs})+'---\nFirst.\n\n[[rr-public-inline:1]]\n\nSecond.\n\n[[rr-public-inline:2]]\n');
 const files=[{name:'article.md',destination:m.destination,data:article},...images.map((data,i)=>({name:refs[i].image.src.slice(7),destination:'public'+refs[i].image.src,data}))];
 const packageReceipt={schema:'rr.inline-media-release-package.v1',state:'private-not-authorized-for-transfer',releaseId:m.releaseId,preparationSha256:sha(raw),revisionSha256:m.revisionSha256,reviewId:m.reviewId,testOnly:false,artifacts:files.map(f=>({name:f.name,destination:f.destination,sha256:sha(f.data),bytes:f.data.length}))};
 const receiptBytes=Buffer.from(JSON.stringify(packageReceipt,null,2)+'\n'),p={files,receipt:packageReceipt,receiptBytes,packageSha256:sha(receiptBytes)};
 const observedAt='2023-11-15T00:00:00Z',observed=Math.floor(Date.parse(observedAt)/1000);
 const r={schema:'rr.inline-media-deployment-receipt.v2',state:'observed-deployed',releaseId:m.releaseId,preparationSha256:sha(raw),packageSha256:p.packageSha256,revisionSha256:m.revisionSha256,reviewId:m.reviewId,publicPath:m.publicPath,prNumber:8,prHead:'b'.repeat(40),mergeCommit:'a'.repeat(40),deploymentCommit:'c'.repeat(40),ci:{run:100,attempt:1,cloudflareCheck:200},project:'ruleandratio',deployment:{id:deployment.id,url:'https://abcd1234.ruleandratio.pages.dev',endedOn:'2023-11-14T23:00:00Z'},artifacts:packageReceipt.artifacts,proofSha256:proof,htmlSha256:html,images:packageReceipt.artifacts.slice(1).map(a=>{const e={sha256:a.sha256,bytes:a.bytes,cacheControl:'public, max-age=31536000, immutable, no-transform'};return {path:'/'+a.destination.slice(7),immutable:e,canonical:e}}),observedAt};
 const row=(patch={},columns={})=>{const receipt_json=JSON.stringify({...r,...patch});return {receipt_json,receipt_sha256:sha(receipt_json),release_id:m.releaseId,merge_commit:r.mergeCommit,deployment_commit:r.deploymentCommit,deployment_id:r.deployment.id,observed_at:observed,recorded_at:observed+1,...columns}};
 return {m,raw,p,r,row};
}

test('inline registered receipt binds regenerated package and supplies only public article metadata',()=>{
 const {m,raw,p,r,row}=inlineFixture();
 assert.deepEqual(inlineReceiptBinding(m,raw,row(),p),r);
 const release=inlineCatalogueRelease(m,raw,row(),p);
 assert.equal(release.source,'inline');
 assert.equal(release.m.title,'Reviewed inline note');
 assert.equal(release.m.artifactSha256,sha(p.files[0].data));
 assert.equal(release.files.length,3);
 const member=catalogueRecord(release.m,release.receiptHash,deployment,commit,{htmlSha256:html,proofSha256:proof},1700100000);
 assert.equal(member.title,'Reviewed inline note');
 assert.equal(member.kind,'article');
 assert.equal(member.staff_receipt_sha256,row().receipt_sha256);
 assert.deepEqual(Object.keys(member).sort(),Object.keys(record).sort());
 for(const patch of [{schema:'rr.inline-media-deployment-receipt.v1'},{state:'private'},{revisionSha256:proof},{reviewId:'other'},{releaseId:doc},{preparationSha256:proof},{packageSha256:proof},{publicPath:'/education/other/'},{project:'other'},{deploymentCommit:'f'.repeat(40)},{mergeCommit:'f'.repeat(40)},{ci:{run:0}},{artifacts:r.artifacts.slice(0,2)},{images:r.images.slice(1)},{images:r.images.map(a=>({...a,canonical:{...a.canonical,bytes:0}}))},{observedAt:'2099-01-01T00:00:00Z'}])assert.throws(()=>inlineReceiptBinding(m,raw,row(patch),p));
 for(const columns of [{receipt_sha256:proof},{release_id:doc},{deployment_id:doc},{recorded_at:0},{observed_at:0}])assert.throws(()=>inlineReceiptBinding(m,raw,row({},columns),p));
 assert.throws(()=>inlineReceiptBinding(m,raw,row(),{...p,receipt:{...p.receipt,preparationSha256:proof}}));
 assert.throws(()=>inlineCatalogueRelease(m,raw,row(),{...p,files:[p.files[0],{...p.files[1],data:Buffer.from('changed')},p.files[2]]}));
});

test('inline sync requires live article and every derivative at both production origins',async()=>{
 const {m,raw,p,row}=inlineFixture(),release=inlineCatalogueRelease(m,raw,row(),p);
 const current={id:deployment.id,url:'https://abcd1234.ruleandratio.pages.dev'},calls=[],evidence={htmlSha256:html,proofSha256:proof};
 const page=async(...args)=>{calls.push(['page',...args]);return evidence};
 const image=async(...args)=>calls.push(['image',...args]);
 assert.deepEqual(await verifyInlineCatalogueLive(release,current,commit,{page,image}),evidence);
 assert.deepEqual(calls,[['page',current,commit,m.publicPath,release.m.artifactSha256],...release.files.slice(1).flatMap(f=>[['image',current.url,f],['image','https://ruleandratio.in',f]])]);
 for(const origin of [current.url,'https://ruleandratio.in'])await assert.rejects(()=>verifyInlineCatalogueLive(release,current,commit,{page,image:async(u)=>{if(u===origin)throw Error('Media verification failed')}}),/Media verification failed/);
 await assert.rejects(()=>verifyInlineCatalogueLive(release,current,commit,{page:async()=>{throw Error('Page verification failed')},image}),/Page verification failed/);
});

test('sync completion gates check and apply behind current approval and deployment revalidation',async()=>{
 for(const [mode,state,outcome] of [['--check','new','eligible'],['--check','already-synced','already-synced'],['--apply','already-synced','already-synced'],['--apply','new','inserted']]){
  let current=state;const calls=[];
  const result=await completeCatalogueSync({record,mode,getState:()=>{calls.push('read');return current},revalidate:async()=>{calls.push('revalidate')},insert:()=>{calls.push('insert');current='already-synced';return [{content_key:record.content_key}]}});
  assert.deepEqual(result,{outcome,contentKey:record.content_key});
  assert.deepEqual(calls,outcome==='inserted'?['read','revalidate','insert','read']:['read','revalidate','read']);
 }
 let writes=0;
 await assert.rejects(()=>completeCatalogueSync({record,mode:'--apply',getState:()=> 'new',revalidate:async()=>{throw Error('Approval or deployment changed')},insert:()=>{writes++}}),/Approval or deployment changed/);
 assert.equal(writes,0);
 let read=0;
 await assert.rejects(()=>completeCatalogueSync({record,mode:'--check',getState:()=>++read===1?'new':'already-synced',revalidate:async()=>{},insert:()=>{writes++}}),/Catalogue changed during verification/);
 assert.equal(writes,0);
});
test('uncertain catalogue insert is reconciled only by exact guarded readback and never replayed',async()=>{
 for(const state of ['already-synced','new','conflict','unavailable']){
  let reads=0,writes=0;
  const attempt=()=>completeCatalogueSync({record,mode:'--apply',getState:()=>{if(++reads===1)return 'new';if(state==='conflict'||state==='unavailable')throw Error('Unsafe readback');return state},revalidate:async()=>{},insert:()=>{writes++;throw Error('Uncertain transport result')}});
  if(state==='already-synced')assert.deepEqual(await attempt(),{outcome:'reconciled',contentKey:record.content_key});
  else await assert.rejects(attempt(),/inspect ledger before retrying/);
  assert.equal(writes,1);assert.equal(reads,2);
 }
});
test('explicit member Cloudflare account must match pinned staging account',()=>{
 const config={name:'rr-members-staging',vars:{APP_MODE:'member',APP_ORIGIN:'https://account-staging.ruleandratio.in',PUBLIC_SITE_ORIGIN:'https://ruleandratio.in'},d1_databases:[{binding:'DB',database_name:'rr-members-staging',database_id:'76ee8d45-b917-4b2b-81ac-acceb7c1b1b1'}]};
 assert.doesNotThrow(()=>memberConfig({...config,account_id:'dd1f027f6ec1fecff734b6f69b7b9579'}));
 assert.throws(()=>memberConfig({...config,account_id:'wrong-account'}),/Unexpected member Cloudflare account/);
});

import {featuredCatalogueRelease} from './featured-member-catalogue.mjs';
import {featuredReceiptBinding} from './inline-member-catalogue.mjs';
import {featuredReceiptInsertSQL,inlineReceiptInsertSQL} from './inline-deployment-registration.mjs';
import {makePackage} from './media-release-package.mjs';
import {createDerivatives} from './media-derivatives.mjs';
import {inspectImage} from '../studio/media-workspace.mjs';
import sharp from 'sharp';

async function featuredFixture(){
 const original=await sharp({create:{width:80,height:40,channels:3,background:'#123456'}}).png().toBuffer();
 const asset={id:'12345678-1234-4234-8234-123456789abc',sha256:sha(original),bytes:original.length,...inspectImage(original),version:1,title:'Private asset',alt_text:'Reviewed alt',caption:'Reviewed caption',credit:'Reviewed credit',rights_note:'Private rights'};
 const evidenceJson=JSON.stringify({releaseScope:'public-release',reviewerName:'Reviewer',summary:'Private summary'}),reviewPlanJson=JSON.stringify(['Review']);
 const m={schema:'rr.media-preparation.v1',state:'private-preparation-only',releaseId:'87654321-1234-4234-8234-123456789abc',documentId:doc,contentKey:'rr-'+doc,revisionSha256:sha('reviewed featured revision'),reviewId:id,slug:'reviewed-featured-note',destination:'src/content/articles/reviewed-featured-note.md',publicPath:'/education/reviewed-featured-note/',target:'public',generation:2,requestedBy:'owner',preparedAt:1700000000,reviewedAt:1699999900,reviewEvidenceSha256:sha(evidenceJson),reviewPlanSha256:sha(reviewPlanJson),profile:'rr.webp.v1',image:{id:asset.id,sha256:asset.sha256,version:asset.version,mime:asset.mime,bytes:asset.bytes,width:asset.width,height:asset.height,title:asset.title,alt:asset.alt_text,caption:asset.caption,credit:asset.credit,rights:asset.rights_note}};
 const raw=Buffer.from(JSON.stringify(m)),generated=await createDerivatives(original,asset);
 const checked={manifest:m,asset,review:{created_at:m.reviewedAt},evidence:JSON.parse(evidenceJson),draft:{data:{title:'Reviewed featured note',description:'Reviewed note',slug:m.slug,type:'education',areas:['msme-law'],jurisdiction:'India',author:'Author',draft:true,featuredMedia:{id:asset.id,sha256:asset.sha256,version:1},sources:[{title:'Primary source',url:'https://example.invalid/law',kind:'primary',pinpoint:'Section 1'}]},body:'Reviewed body.\n'}};
 const p=makePackage(raw,checked,generated),observedAt='2023-11-15T00:00:00Z',observed=Math.floor(Date.parse(observedAt)/1000);
 const r={schema:'rr.media-deployment-receipt.v2',state:'observed-deployed',releaseId:m.releaseId,preparationSha256:sha(raw),packageSha256:p.packageSha256,revisionSha256:m.revisionSha256,reviewId:m.reviewId,publicPath:m.publicPath,prNumber:9,prHead:'b'.repeat(40),mergeCommit:'a'.repeat(40),deploymentCommit:'c'.repeat(40),ci:{run:100,attempt:1,cloudflareCheck:200},project:'ruleandratio',deployment:{id:deployment.id,url:'https://abcd1234.ruleandratio.pages.dev',endedOn:'2023-11-14T23:00:00Z'},artifacts:p.receipt.artifacts,proofSha256:proof,htmlSha256:html,images:p.receipt.artifacts.slice(1).map(a=>{const e={sha256:a.sha256,bytes:a.bytes,cacheControl:'public, max-age=31536000, immutable, no-transform'};return {path:'/'+a.destination.slice(7),immutable:e,canonical:e}}),observedAt};
 const row=(patch={},columns={})=>{const receipt_json=JSON.stringify({...r,...patch});return {receipt_json,receipt_sha256:sha(receipt_json),release_id:m.releaseId,merge_commit:r.mergeCommit,deployment_commit:r.deploymentCommit,deployment_id:r.deployment.id,observed_at:observed,recorded_at:observed+1,...columns}};
 return {m,raw,p,r,row,asset,approvalSnapshot:{evidenceJson,reviewPlanJson}};
}

test('featured-only real regenerated WebP package binds a registered v2 receipt and emits only public catalogue metadata',async()=>{
 const {m,raw,p,r,row}=await featuredFixture();
 const release=featuredCatalogueRelease(m,raw,row(),p);
 assert.deepEqual(featuredReceiptBinding(m,raw,row(),p),r);
 assert.equal(release.source,'featured');assert.equal(release.files.length,3);
 assert.equal(release.m.artifactSha256,sha(p.files[0].data));
 assert.equal(release.m.title,'Reviewed featured note');
 const member=catalogueRecord(release.m,release.receiptHash,deployment,commit,{htmlSha256:html,proofSha256:proof},1700100000);
 assert.deepEqual(Object.keys(member).sort(),Object.keys(record).sort());
 assert.equal(member.staff_receipt_sha256,row().receipt_sha256);
 for(const patch of [{schema:'rr.media-deployment-receipt.v1'},{schema:'rr.inline-media-deployment-receipt.v2'},{reviewId:'other'},{packageSha256:proof},{preparationSha256:proof},{publicPath:'/education/other/'},{ci:{run:1,attempt:1}},{artifacts:r.artifacts.slice(0,2)},{images:r.images.slice(0,1)},{images:r.images.map(a=>({...a,immutable:{...a.immutable,sha256:proof}}))},{observedAt:'2099-01-01T00:00:00Z'}])assert.throws(()=>featuredCatalogueRelease(m,raw,row(patch),p));
 for(const columns of [{receipt_sha256:proof},{release_id:doc},{recorded_at:0},{deployment_commit:proof}])assert.throws(()=>featuredCatalogueRelease(m,raw,row({},columns),p));
 assert.throws(()=>inlineReceiptBinding(m,raw,row(),p));
 assert.throws(()=>featuredCatalogueRelease(m,raw,row(),{...p,packageSha256:proof}));
 assert.throws(()=>featuredCatalogueRelease(m,raw,row(),{...p,files:[...p.files.slice(0,2),{...p.files[2],data:Buffer.from('changed')}]}));
 assert.throws(()=>featuredCatalogueRelease({...m,target:'premium'},raw,row(),p));
});

test('featured catalogue verifies both derivatives at both origins before any insertion',async()=>{
 const {m,raw,p,row}=await featuredFixture(),release=featuredCatalogueRelease(m,raw,row(),p);
 const current={id:deployment.id,url:'https://abcd1234.ruleandratio.pages.dev'},calls=[],evidence={htmlSha256:html,proofSha256:proof};
 const page=async(...args)=>{calls.push(['page',...args]);return evidence};
 const image=async(...args)=>calls.push(['image',...args]);
 assert.deepEqual(await verifyInlineCatalogueLive(release,current,commit,{page,image}),evidence);
 assert.deepEqual(calls,[['page',current,commit,m.publicPath,release.m.artifactSha256],...release.files.slice(1).flatMap(f=>[['image',current.url,f],['image','https://ruleandratio.in',f]])]);
 for(const u of [current.url,'https://ruleandratio.in'])for(const f of release.files.slice(1))await assert.rejects(()=>verifyInlineCatalogueLive(release,current,commit,{page,image:async(origin,file)=>{if(origin===u&&file===f)throw Error('Media verification failed')}}),/Media verification failed/);
});

test('featured registration atomically requires current review, authority, identity and exact registered image version; ledger is append-only',async()=>{
 const {m,raw,p,r,asset,approvalSnapshot}=await featuredFixture(),db=new DatabaseSync(':memory:');
 try{
  db.exec(`CREATE TABLE editorial_release_contracts(id TEXT PRIMARY KEY,document_id TEXT,contract_sha256 TEXT,contract_json TEXT,generation INTEGER,revision_hash TEXT,review_id TEXT,requested_by TEXT,created_at INTEGER);
  CREATE TABLE editorial_release_identities(document_id TEXT PRIMARY KEY,target TEXT,slug TEXT,content_key TEXT,public_path TEXT);
  CREATE TABLE editorial_documents(id TEXT PRIMARY KEY,generation INTEGER,current_revision_hash TEXT,current_review_id TEXT,status TEXT,review_plan_hash TEXT,review_plan_json TEXT);
  CREATE TABLE editorial_reviews(id TEXT PRIMARY KEY,document_id TEXT,decision TEXT,revision_hash TEXT,review_plan_hash TEXT,evidence_json TEXT,reviewer_id TEXT,created_at INTEGER);
  CREATE TABLE staff_accounts(id TEXT PRIMARY KEY,status TEXT,role TEXT);
  CREATE TABLE staff_media_assets(id TEXT PRIMARY KEY,sha256 TEXT,mime TEXT,bytes INTEGER,width INTEGER,height INTEGER);
  CREATE TABLE staff_media_metadata(asset_id TEXT,version INTEGER,title TEXT,alt_text TEXT,caption TEXT,credit TEXT,rights_note TEXT,PRIMARY KEY(asset_id,version));`);
  db.exec(readFileSync(new URL('../studio/migrations/0023_featured_deployment_receipts.sql',import.meta.url),'utf8'));
  db.prepare('INSERT INTO editorial_release_contracts VALUES (?,?,?,?,?,?,?,?,?)').run(m.releaseId,m.documentId,sha(raw),raw.toString(),m.generation,m.revisionSha256,m.reviewId,m.requestedBy,m.preparedAt);
  db.prepare('INSERT INTO editorial_release_identities VALUES (?,?,?,?,?)').run(m.documentId,'public',m.slug,m.contentKey,m.publicPath);
  db.prepare('INSERT INTO editorial_documents VALUES (?,?,?,?,?,?,?)').run(m.documentId,m.generation,m.revisionSha256,m.reviewId,'approved',m.reviewPlanSha256,approvalSnapshot.reviewPlanJson);
  db.prepare('INSERT INTO editorial_reviews VALUES (?,?,?,?,?,?,?,?)').run(m.reviewId,m.documentId,'approved',m.revisionSha256,m.reviewPlanSha256,approvalSnapshot.evidenceJson,'reviewer',m.reviewedAt);
  db.exec("INSERT INTO staff_accounts VALUES ('owner','active','owner'),('reviewer','active','reviewer')");
  db.prepare('INSERT INTO staff_media_assets VALUES (?,?,?,?,?,?)').run(asset.id,asset.sha256,asset.mime,asset.bytes,asset.width,asset.height);
  db.prepare('INSERT INTO staff_media_metadata VALUES (?,?,?,?,?,?,?)').run(asset.id,asset.version,asset.title,asset.alt_text,asset.caption,asset.credit,asset.rights_note);
  const input={manifest:m,raw,receipt:r,pkg:p,approvalSnapshot},insert=featuredReceiptInsertSQL(input);
  assert.throws(()=>inlineReceiptInsertSQL(input));
  assert.throws(()=>featuredReceiptInsertSQL({...input,receipt:{...r,schema:'rr.media-deployment-receipt.v1'}}));
  assert.ok(insert.params.includes(asset.rights_note));assert.ok(!insert.sql.includes(asset.rights_note));
  for(const [change,restore] of [
   ["UPDATE editorial_documents SET generation=3","UPDATE editorial_documents SET generation=2"],
   ["UPDATE editorial_documents SET status='draft'","UPDATE editorial_documents SET status='approved'"],
   ["UPDATE staff_accounts SET status='disabled' WHERE id='reviewer'","UPDATE staff_accounts SET status='active'"],
   ["UPDATE staff_accounts SET role='reviewer' WHERE id='owner'","UPDATE staff_accounts SET role='owner' WHERE id='owner'"],
   ["UPDATE editorial_release_identities SET target='premium'","UPDATE editorial_release_identities SET target='public'"],
   ["UPDATE staff_media_metadata SET version=2","UPDATE staff_media_metadata SET version=1"],
   ["UPDATE staff_media_metadata SET alt_text='Changed'","UPDATE staff_media_metadata SET alt_text='Reviewed alt'"],
   ["UPDATE staff_media_assets SET width=99","UPDATE staff_media_assets SET width=80"]
  ]){
   db.exec(change);assert.equal(db.prepare(insert.sql).all(...insert.params).length,0);db.exec(restore);
  }
  assert.equal(db.prepare(insert.sql).get(...insert.params).receipt_sha256,insert.hash);
  assert.throws(()=>db.prepare(insert.sql).all(...insert.params));
  assert.throws(()=>db.exec('UPDATE editorial_featured_deployment_receipts SET observed_at=0'));
  assert.throws(()=>db.exec('DELETE FROM editorial_featured_deployment_receipts'));
  assert.throws(()=>db.exec('INSERT OR REPLACE INTO editorial_featured_deployment_receipts SELECT * FROM editorial_featured_deployment_receipts'));
  assert.equal(db.prepare('SELECT status FROM editorial_documents').get().status,'approved');
 }finally{db.close()}
});

import {parseCatalogueHandoffFlags,registerReceiptAndHandoff} from './receipt-catalogue-handoff.mjs';

test('automatic catalogue handoff is explicit, record-only and rejects reordered or duplicate flags',()=>{
 const historical=['--historical-ci','100','1','200'];
 for(const prefix of [[],historical]){
  assert.deepEqual(parseCatalogueHandoffFlags(prefix),{record:false,syncCatalogue:false,remaining:prefix});
  assert.deepEqual(parseCatalogueHandoffFlags([...prefix,'--record']),{record:true,syncCatalogue:false,remaining:prefix});
  assert.deepEqual(parseCatalogueHandoffFlags([...prefix,'--record','--sync-catalogue']),{record:true,syncCatalogue:true,remaining:prefix});
 }
 for(const flags of [['--sync-catalogue'],['--sync-catalogue','--record'],['--record','--record'],['--record','--sync-catalogue','--sync-catalogue'],['--record','unexpected'],['--record',...historical,'--sync-catalogue']])assert.throws(()=>parseCatalogueHandoffFlags(flags));
 for(const flags of [['--record'],['--record','--sync-catalogue']])assert.throws(()=>parseCatalogueHandoffFlags(flags,{allowRecord:false}));
 assert.deepEqual(parseCatalogueHandoffFlags([],{allowRecord:false}),{record:false,syncCatalogue:false,remaining:[]});
});

test('record-only behaviour remains unchanged and verified handoff follows exact receipt acknowledgement once',async()=>{
 const root='trusted-root',hash='a'.repeat(64);
 for(const [syncCatalogue,outcome] of [[false,'not-requested'],[true,'inserted'],[true,'already-synced'],[true,'reconciled']]){
  const calls=[];
  const result=await registerReceiptAndHandoff({root,id,expectedHash:hash,syncCatalogue,register:async()=>{calls.push('register');return hash},sync:async(...args)=>{calls.push(args);return {outcome,contentKey:record.content_key}},log:()=>{},warn:()=>assert.fail('Unexpected warning')});
  assert.deepEqual(result,{receiptHash:hash,catalogueOutcome:outcome});
  assert.deepEqual(calls,syncCatalogue?['register',[root,id,'--apply',{expectedReceiptHash:hash}]]:['register']);
 }
});

test('failed or mismatched staff registration never triggers catalogue synchronisation',async()=>{
 const expectedHash='a'.repeat(64),warnings=[];
 for(const register of [async()=>{throw Error('Registration rejected')},async()=> 'b'.repeat(64),async()=>undefined]){
  let calls=0;
  await assert.rejects(()=>registerReceiptAndHandoff({root:'trusted-root',id,expectedHash,syncCatalogue:true,register,sync:async()=>{calls++;assert.fail('Sync must not run')},log:()=>assert.fail('No success message'),warn:s=>warnings.push(s)}));
  assert.equal(calls,0);
 }
 assert.equal(warnings.length,3);assert.ok(warnings.every(s=>s.includes('No catalogue handoff attempted')));
});

test('post-registration failures preserve acknowledgement, never replay either write and give read-only recovery',async()=>{
 const expectedHash='a'.repeat(64);
 for(const syncResult of ['throw','eligible','unexpected']){
  let registers=0,syncs=0;
  const warnings=[],logs=[];
  const result=await registerReceiptAndHandoff({root:'trusted-root',id,expectedHash,syncCatalogue:true,register:async()=>{registers++;return expectedHash},sync:async()=>{syncs++;if(syncResult==='throw')throw Error('Private transport details');return {outcome:syncResult,contentKey:record.content_key}},log:(...a)=>logs.push(a.join(' ')),warn:s=>warnings.push(s)});
  assert.deepEqual(result,{receiptHash:expectedHash,catalogueOutcome:'not-confirmed'});
  assert.equal(registers,1);assert.equal(syncs,1);
  assert.ok(logs[0].includes(expectedHash));
  assert.ok(warnings.some(s=>s.includes('do not repeat receipt registration')));
  assert.ok(warnings.some(s=>s==='Recovery: node scripts/public-member-catalogue-sync.mjs '+id+' --check'));
  assert.ok(!warnings.join(' ').includes('Private transport details'));
 }
});
