import {publicationFetch} from './publication-access.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {buildProof,publicationRoute} from './build-public-provenance.mjs';
import {mergedPR,canonicalDeployment,verifyProof,privateReceiptPath,receiptInsertSQL} from './public-release-provenance.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const commit='a'.repeat(40),head='b'.repeat(40),projectId='project-id',name='ruleandratio',html=Buffer.from('<html>Reviewed content</html>'),home=Buffer.from('<html>Home</html>');
const path='/education/approved-example/',raw=Buffer.from('---\nslug: approved-example\ntype: education\ndraft: false\n---\nReviewed content\n');
test('build proof binds only published source bytes and actual route HTML',()=>{
 const file='src/content/articles/approved-example.md',draft='src/content/articles/private.md';
 const proof=buildProof({commit,files:[file,draft],read:f=>f===file?raw:Buffer.from('---\nslug: private\ndraft: true\n---\nPRIVATE MARKER'),html:r=>r==='/'?home:html});
 assert.deepEqual(Object.keys(proof.publications),[path]);
 assert.equal(proof.publications[path].artifactSha256,sha(raw));
 assert.equal(verifyProof(proof,{commit,path,artifactSha256:sha(raw),html}),sha(html));
 assert.equal(verifyProof(proof,{commit,path:'/',html:home}),sha(home));
 assert.ok(!JSON.stringify(proof).includes('PRIVATE MARKER'));
 assert.equal(publicationRoute({slug:'some-act',draft:false},true),'/bare-acts/acts/some-act/');
 for(const slug of ['rr-test-news','editorial-workflow-test','premium-workflow-test'])assert.throws(()=>publicationRoute({slug,type:'education',draft:false},false));
 assert.throws(()=>verifyProof(proof,{commit:head,path,artifactSha256:sha(raw),html}));
 assert.throws(()=>verifyProof(proof,{commit,path,artifactSha256:sha(home),html}));
 assert.throws(()=>verifyProof(proof,{commit,path,artifactSha256:sha(raw),html:home}));
 assert.throws(()=>verifyProof(proof,{commit,path:'/missing/',artifactSha256:sha(raw),html}));
});
const deployment={id:'a'.repeat(8)+'-aaaa-aaaa-aaaa-'+'a'.repeat(12),project_id:projectId,project_name:name,environment:'production',is_skipped:false,latest_stage:{name:'deploy',status:'success',ended_on:'2026-12-01T00:00:00Z'},deployment_trigger:{metadata:{branch:'main',commit_hash:commit,commit_dirty:false}},url:'https://abcd1234.ruleandratio.pages.dev'};
const project={id:projectId,name,production_branch:'main',source:{type:'github',config:{owner:'MrLluminati',repo_name:'ruleandratio'}},domains:['ruleandratio.in'],canonical_deployment:deployment};
test('canonical production deployment rejects preview, dirty, failed, wrong commit and foreign host',()=>{
 assert.equal(canonicalDeployment(project,name,commit).id,deployment.id);
 for(const patch of [{environment:'preview'},{is_skipped:true},{latest_stage:{name:'deploy',status:'failure'}},{deployment_trigger:{metadata:{branch:'main',commit_hash:head,commit_dirty:false}}},{deployment_trigger:{metadata:{branch:'main',commit_hash:commit,commit_dirty:true}}},{url:'https://evil.example'},{url:'https://abcd1234.ruleandratio.pages.dev/other'},{project_id:'other'}])assert.throws(()=>canonicalDeployment({...project,canonical_deployment:{...deployment,...patch}},name,commit));
 assert.throws(()=>canonicalDeployment({...project,domains:[]},name,commit));
 assert.throws(()=>canonicalDeployment({...project,source:{type:'github',config:{owner:'other',repo_name:'ruleandratio'}}},name,commit));
});
test('merged PR identity and private receipt destination are checked',()=>{
 const repo={full_name:'MrLluminati/ruleandratio'},branch='rr-release/approved-example-1234567890abcdef',number=21;
 const pr={number,state:'closed',merged:true,merged_at:'2026-12-01T00:00:00Z',draft:false,base:{repo,ref:'main'},head:{repo,ref:branch,sha:head},merge_commit_sha:commit,changed_files:1};
 assert.deepEqual(mergedPR(pr,{number,branch}),{head,commit});
 for(const patch of [{merged:false},{state:'open'},{changed_files:2},{base:{repo,ref:'other'}},{head:{...pr.head,ref:'other'}}])assert.throws(()=>mergedPR({...pr,...patch},{number,branch}));
 const scratch=mkdtempSync(join(tmpdir(),'rr-proof-test-')),root=join(scratch,'repo');mkdirSync(root);
 try{assert.throws(()=>privateReceiptPath(root,join(root,'receipt.json')));assert.throws(()=>privateReceiptPath(root,join(scratch,'receipt.txt')));assert.equal(privateReceiptPath(root,join(scratch,'receipt.json')),join(realpathSync(scratch),'receipt.json'))}finally{rmSync(scratch,{recursive:true,force:true})}
});

test('private deployment ledger atomically refuses stale or restricted approval and cannot be overwritten',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(`CREATE TABLE editorial_release_contracts(id TEXT PRIMARY KEY,document_id TEXT,contract_sha256 TEXT,contract_json TEXT,generation INTEGER,revision_hash TEXT,review_id TEXT,requested_by TEXT);
  CREATE TABLE editorial_release_identities(document_id TEXT PRIMARY KEY,target TEXT,slug TEXT,content_key TEXT,public_path TEXT);
  CREATE TABLE editorial_documents(id TEXT PRIMARY KEY,generation INTEGER,current_revision_hash TEXT,current_review_id TEXT,status TEXT,review_plan_hash TEXT);
  CREATE TABLE editorial_reviews(id TEXT PRIMARY KEY,document_id TEXT,decision TEXT,revision_hash TEXT,review_plan_hash TEXT,evidence_json TEXT,reviewer_id TEXT);
  CREATE TABLE staff_accounts(id TEXT PRIMARY KEY,status TEXT,role TEXT);`);
  db.exec(readFileSync(new URL('../studio/migrations/0015_public_deployment_receipts.sql',import.meta.url),'utf8'));
  const m={releaseId:'release',documentId:'doc',generation:2,revisionSha256:'c'.repeat(64),reviewId:'review',reviewPlanSha256:'d'.repeat(64),slug:'approved-example',contentKey:'rr-doc',publicPath:path,artifactSha256:sha(raw)};
  const manifest=Buffer.from(JSON.stringify(m)),receipt={schema:'rr.public-deployment-receipt.v1',state:'observed-deployed',releaseId:m.releaseId,contractSha256:sha(manifest),artifactSha256:m.artifactSha256,publicPath:path,mergeCommit:commit,deployment:{id:deployment.id},observedAt:'2026-12-01T00:00:00Z'};
  db.prepare('INSERT INTO editorial_release_contracts VALUES (?,?,?,?,?,?,?,?)').run(m.releaseId,m.documentId,sha(manifest),manifest.toString(),m.generation,m.revisionSha256,m.reviewId,'owner');
  db.prepare('INSERT INTO editorial_release_identities VALUES (?,?,?,?,?)').run(m.documentId,'public',m.slug,m.contentKey,path);
  db.prepare('INSERT INTO editorial_documents VALUES (?,?,?,?,?,?)').run(m.documentId,m.generation,m.revisionSha256,m.reviewId,'approved',m.reviewPlanSha256);
  db.prepare('INSERT INTO editorial_reviews VALUES (?,?,?,?,?,?,?)').run(m.reviewId,m.documentId,'approved',m.revisionSha256,m.reviewPlanSha256,JSON.stringify({releaseScope:'restricted'}),'reviewer');
  db.exec("INSERT INTO staff_accounts VALUES ('owner','active','owner'),('reviewer','active','reviewer')");
  const insert=receiptInsertSQL(m,receipt,manifest);
  assert.equal(db.prepare(insert.sql).all().length,0);
  db.prepare('UPDATE editorial_reviews SET evidence_json=?').run(JSON.stringify({releaseScope:'public-release'}));
  db.exec("UPDATE editorial_documents SET generation=3");
  assert.equal(db.prepare(insert.sql).all().length,0);
  db.exec("UPDATE editorial_documents SET generation=2; UPDATE staff_accounts SET status='disabled' WHERE id='reviewer'");
  assert.equal(db.prepare(insert.sql).all().length,0);
  db.exec("UPDATE staff_accounts SET status='active'");
  assert.equal(db.prepare(insert.sql).get().receipt_sha256,insert.hash);
  assert.throws(()=>db.prepare(insert.sql).all());
  assert.throws(()=>db.exec("UPDATE editorial_public_deployment_receipts SET observed_at=0"));
  assert.throws(()=>db.exec("DELETE FROM editorial_public_deployment_receipts"));
  assert.equal(db.prepare("SELECT status FROM editorial_documents").get().status,'approved');
 }finally{db.close()}
});

test('publication Access credentials are optional as a pair and scoped to canonical and immutable HTTPS hosts',async()=>{
 const env={RR_ACCESS_CLIENT_ID:'test-id.access',RR_ACCESS_CLIENT_SECRET:'test-secret'};
 const seen=[];
 const fetchImpl=async(url,options)=>{seen.push({url,options});return new Response('ok',{status:200})};
 for(const url of ['https://ruleandratio.in/rr-public-provenance.json','https://614c76cc.ruleandratio.pages.dev/education/approved-example/']){
  await publicationFetch(url,{env,fetchImpl,accept:'image/webp'});
  const call=seen.at(-1);
  assert.equal(call.url,url);
  assert.equal(call.options.method,'GET');
  assert.equal(call.options.redirect,'error');
  assert.equal(call.options.headers['CF-Access-Client-Id'],env.RR_ACCESS_CLIENT_ID);
  assert.equal(call.options.headers['CF-Access-Client-Secret'],env.RR_ACCESS_CLIENT_SECRET);
  assert.equal(call.options.headers['Cache-Control'],'no-cache');
  assert.equal(call.options.headers.Accept,'image/webp');
  assert.ok(!('Authorization' in call.options.headers));
 }
 await publicationFetch('https://ruleandratio.in/',{env:{},fetchImpl});
 assert.deepEqual(seen.at(-1).options.headers,{'Cache-Control':'no-cache'});
 const count=seen.length;
 for(const url of ['http://ruleandratio.in/','https://ruleandratio.in:8443/','https://ruleandratio.in.evil.invalid/','https://evil.invalid/','https://account-staging.ruleandratio.in/','https://admin-staging.ruleandratio.in/','https://public-staging.ruleandratio.in/','https://api.cloudflare.com/','https://ruleandratio.pages.dev/','https://branch-preview.ruleandratio.pages.dev/','https://user@ruleandratio.in/','https://ruleandratio.in/?x=1','https://ruleandratio.in/#x'])
  await assert.rejects(publicationFetch(url,{env,fetchImpl}),/destination/);
 for(const invalid of [{RR_ACCESS_CLIENT_ID:env.RR_ACCESS_CLIENT_ID},{RR_ACCESS_CLIENT_SECRET:env.RR_ACCESS_CLIENT_SECRET},{...env,RR_ACCESS_CLIENT_SECRET:''},{...env,RR_ACCESS_CLIENT_SECRET:'bad\nvalue'}])
  await assert.rejects(publicationFetch('https://ruleandratio.in/',{env:invalid,fetchImpl}),/Set both/);
 assert.equal(seen.length,count);
});
test('publication transport fails closed on redirects, denied responses and network errors without disclosing credentials',async()=>{
 const env={RR_ACCESS_CLIENT_ID:'test-id.access',RR_ACCESS_CLIENT_SECRET:'test-secret'};
 const url='https://ruleandratio.in/';
 for(const status of [301,302,401,403,404,500])
  await assert.rejects(publicationFetch(url,{env,fetchImpl:async()=>new Response(null,{status})}),/did not return HTTP 200/);
 await assert.rejects(publicationFetch(url,{env,fetchImpl:async()=>({status:200,redirected:true})}),/did not return HTTP 200/);
 await assert.rejects(publicationFetch(url,{env,fetchImpl:async()=>{throw Error(env.RR_ACCESS_CLIENT_SECRET)}}),e=>e.message.includes('network error or redirect')&&!e.message.includes(env.RR_ACCESS_CLIENT_SECRET));
});
