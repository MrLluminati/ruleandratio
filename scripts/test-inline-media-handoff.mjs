import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {verifyRegistrationTree,inlineReceiptInsertSQL,checkRegistrationCommit,submitInlineReceipt,verifyRegistrationConfig} from './inline-deployment-registration.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stringify} from 'yaml';
import {git,sha} from './public-release-bridge.mjs';
import {blobHash,repository} from './media-handoff-contract.mjs';
import {inlineReleaseFiles,inlineBranch,inlineAdditions,verifyInlineCommit,checkInlineCommit,verifyInlinePR,verifyCloudflareCheck,historicalInlineCI} from './inline-media-handoff-contract.mjs';

const manifest={schema:'rr.inline-media-preparation.v1',slug:'reviewed-example',destination:'src/content/articles/reviewed-example.md',publicPath:'/education/reviewed-example/',target:'public',releaseId:'release-id',revisionSha256:'a'.repeat(64),reviewId:'review-id',placements:[{},{}]};
const imageBytes=[Buffer.from('fixture image 1'),Buffer.from('fixture image 2')];
const refs=imageBytes.map(data=>({image:{src:'/media/featured-'+sha(data)+'.webp',sha256:sha(data),width:80,height:40},alt:'Alt',caption:'Caption',credit:'Credit'}));
const source=Buffer.from('---\n'+stringify({draft:false,slug:manifest.slug,type:'education',inlineImages:refs})+'---\nFirst.\n\n[[rr-public-inline:1]]\n\nSecond.\n\n[[rr-public-inline:2]]\n');
const packageFiles=[{name:'article.md',destination:manifest.destination,data:source},...imageBytes.map((data,i)=>({name:refs[i].image.src.slice(7),destination:'public'+refs[i].image.src,data}))];
function pack(files=packageFiles){
 const receipt={schema:'rr.inline-media-release-package.v1',state:'private-not-authorized-for-transfer',releaseId:manifest.releaseId,revisionSha256:manifest.revisionSha256,reviewId:manifest.reviewId,testOnly:false,artifacts:files.map(f=>({name:f.name,destination:f.destination,sha256:sha(f.data),bytes:f.data.length}))};
 const receiptBytes=Buffer.from(JSON.stringify(receipt,null,2)+'\n');
 return {files,receipt,receiptBytes,packageSha256:sha(receiptBytes)};
}
const p=pack(),files=inlineReleaseFiles(p,manifest),base='a'.repeat(40),head='b'.repeat(40),branch=inlineBranch(manifest,p);
const line=f=>'100644 blob '+f.blob+'\t'+f.destination;
const tree=files.map(line).join('\n');
const diff=f=>f.map(x=>'A\t'+x.destination).join('\n');
test('inline package handoff validates exact referenced artifacts and receipt, rejects synthetic identities',()=>{
 assert.equal(files.length,3);
 assert.ok(branch.startsWith('rr-inline-media-release/'));
 for(const bad of [pack(packageFiles.slice(0,2)),pack([...packageFiles,packageFiles[2]]),{...p,packageSha256:'f'.repeat(64)},pack([packageFiles[0],{...packageFiles[1],data:Buffer.from('tampered')},packageFiles[2]])])assert.throws(()=>inlineReleaseFiles(bad,manifest));
 assert.throws(()=>inlineReleaseFiles(p,{...manifest,slug:'image-test-2',destination:'src/content/articles/image-test-2.md'}),/Synthetic test/);
});
test('variable-length additions permit only exact derivative reuse, never article overwrite',()=>{
 for(const reused of [[],[files[1]],[files[1],files[2]]]){
  const baseTree=reused.map(line).join('\n'),added=inlineAdditions(files,baseTree);
  assert.equal(added.length,3-reused.length);
  assert.deepEqual(verifyInlineCommit({base,head,parents:head+' '+base,diff:diff(added),tree,baseTree,files}),added);
 }
 assert.throws(()=>inlineAdditions(files,line(files[0])),/Existing article/);
 assert.throws(()=>inlineAdditions(files,line(files[1]).replace(files[1].blob,'f'.repeat(40))),/conflicting derivative/);
 const input={base,head,parents:head+' '+base,diff:diff(files),tree,baseTree:'',files};
 for(const patch of [{diff:input.diff+'\nA\tprivate.json'},{tree:tree.replace('100644','120000')},{parents:head+' '+base+' '+head},{diff:input.diff.replace('A\t','M\t')}])assert.throws(()=>verifyInlineCommit({...input,...patch}));
});
test('real Git one-commit release can reuse a preexisting identical derivative',()=>{
 const root=mkdtempSync(join(tmpdir(),'rr-inline-git-'));
 try{
  git(root,['init','-q']);git(root,['config','user.name','Synthetic Test']);git(root,['config','user.email','test@example.invalid']);
  const stage=i=>{
   const f=files[i];mkdirSync(join(root,f.destination.split('/').slice(0,-1).join('/')),{recursive:true});
   writeFileSync(join(root,f.destination),packageFiles[i].data);
   const blob=git(root,['hash-object','-w','--no-filters','--',f.destination]);assert.equal(blob,blobHash(packageFiles[i].data));
   git(root,['update-index','--add','--cacheinfo','100644,'+blob+','+f.destination]);
  };
  stage(1);const first=git(root,['commit-tree',git(root,['write-tree']),'-m','Fixture base']);
  git(root,['update-ref','HEAD',first]);stage(0);stage(2);
  const actual=git(root,['commit-tree',git(root,['write-tree']),'-p',first,'-m','Fixture release']);
  assert.deepEqual(checkInlineCommit(root,actual,first,files),[files[0],files[2]]);
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('PR and Cloudflare checks must match exact reviewed head and dynamic file count',()=>{
 const repo={full_name:repository},pr={number:8,state:'open',merged:false,draft:false,mergeable:true,mergeable_state:'clean',changed_files:2,base:{ref:'main',sha:base,repo},head:{ref:branch,sha:head,repo}},expected={base,head,branch,number:8,addedCount:2};
 assert.equal(verifyInlinePR(pr,expected),8);
 assert.throws(()=>verifyInlinePR({...pr,changed_files:3},expected));
 assert.throws(()=>verifyInlinePR({...pr,draft:true},expected));
 assert.equal(verifyInlinePR({...pr,draft:true},{...expected,draftAllowed:true}),8);
 assert.equal(verifyInlinePR({...pr,state:'closed',merged:true,merged_at:'2026-12-05',merge_commit_sha:'e'.repeat(40)},{...expected,merged:true}),8);
 const c={id:1,name:'Cloudflare Pages',head_sha:head,app:{slug:'cloudflare-workers-and-pages'},status:'completed',conclusion:'success'};
 assert.equal(verifyCloudflareCheck([c],head),1);
 for(const checks of [[],[{...c,head_sha:base}],[{...c,app:{slug:'other'}}],[c,{...c,id:2,status:'in_progress'}]])assert.throws(()=>verifyCloudflareCheck(checks,head));
});

test('historical CI requires merged PR and previously verified exact IDs; rejects conflicting or newer evidence',()=>{
 const repo={full_name:repository},number=8,pr={number,state:'closed',merged:true,merged_at:'2026-12-05',head:{sha:head,ref:branch,repo},base:{ref:'main',repo}};
 const expected={run:100,attempt:1,cloudflareCheck:200},context={head,branch,number,pr,expected};
 const run={id:100,run_attempt:1,head_sha:head,head_branch:branch,event:'pull_request',status:'completed',conclusion:'success',pull_requests:[]};
 assert.equal(historicalInlineCI([run],context).association,'administrator-confirmed-premerge-run');
 assert.equal(historicalInlineCI([{...run,pull_requests:[{number}]}],context).association,'github-pr-associated');
 for(const runs of [[],[{...run,pull_requests:[{number:9}]}],[{...run,pull_requests:undefined}],[{...run,head_sha:base}],[{...run,head_branch:'other'}],[{...run,event:'push'}],[{...run,run_attempt:2}],[{...run,conclusion:'failure'}],[run,{...run,id:101}],[run,{...run,id:101,conclusion:'failure'}]])assert.throws(()=>historicalInlineCI(runs,context));
 for(const patch of [{pr:{...pr,state:'open',merged:false}},{pr:{...pr,number:9}},{pr:{...pr,head:{...pr.head,sha:base}}},{expected:undefined},{expected:{...expected,run:99}},{expected:{...expected,cloudflareCheck:0}}])assert.throws(()=>historicalInlineCI([run],{...context,...patch}));
});

test('registration tree rejects missing, changed or nonregular artifacts',()=>{
 verifyRegistrationTree(tree,files);
 for(const bad of [line(files[0]),tree.replace(files[1].blob,'f'.repeat(40)),tree.replace('100644','120000'),tree+'\n'+line(files[0])])assert.throws(()=>verifyRegistrationTree(bad,files));
});
test('inline receipt SQL uses current exact approval and append-only separate staff ledger',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(`CREATE TABLE editorial_release_contracts(id TEXT PRIMARY KEY,document_id TEXT,contract_sha256 TEXT,contract_json TEXT,generation INTEGER,revision_hash TEXT,review_id TEXT,requested_by TEXT,created_at INTEGER);
  CREATE TABLE editorial_release_identities(document_id TEXT PRIMARY KEY,target TEXT,slug TEXT,content_key TEXT,public_path TEXT);
  CREATE TABLE editorial_documents(id TEXT PRIMARY KEY,generation INTEGER,current_revision_hash TEXT,current_review_id TEXT,status TEXT,review_plan_hash TEXT,review_plan_json TEXT);
  CREATE TABLE editorial_reviews(id TEXT PRIMARY KEY,document_id TEXT,decision TEXT,revision_hash TEXT,review_plan_hash TEXT,evidence_json TEXT,reviewer_id TEXT,created_at INTEGER);
  CREATE TABLE staff_accounts(id TEXT PRIMARY KEY,status TEXT,role TEXT);`);
  db.exec(readFileSync(new URL('../studio/migrations/0021_inline_deployment_receipts.sql',import.meta.url),'utf8'));
  const evidenceJson=JSON.stringify({releaseScope:'public-release',note:"test ' quoted "+'x'.repeat(35000)}),reviewPlanJson=JSON.stringify(['Review']),approvalSnapshot={evidenceJson,reviewPlanJson};
  const m={...manifest,documentId:'doc',contentKey:'key',generation:2,requestedBy:'owner',preparedAt:100,reviewedAt:90,reviewEvidenceSha256:sha(evidenceJson),reviewPlanSha256:sha(reviewPlanJson)};
  const raw=Buffer.from(JSON.stringify(m)),receipt={schema:'rr.inline-media-deployment-receipt.v2',state:'observed-deployed',releaseId:m.releaseId,preparationSha256:sha(raw),packageSha256:p.packageSha256,revisionSha256:m.revisionSha256,reviewId:m.reviewId,publicPath:m.publicPath,prHead:head,prNumber:8,mergeCommit:base,deploymentCommit:head,deployment:{id:'a'.repeat(8)+'-aaaa-aaaa-aaaa-'+'a'.repeat(12)},proofSha256:sha('proof'),htmlSha256:sha('html'),artifacts:p.receipt.artifacts,observedAt:'2026-12-06T00:00:00Z'};
  db.prepare('INSERT INTO editorial_release_contracts VALUES (?,?,?,?,?,?,?,?,?)').run(m.releaseId,m.documentId,sha(raw),raw.toString(),m.generation,m.revisionSha256,m.reviewId,m.requestedBy,m.preparedAt);
  db.prepare('INSERT INTO editorial_release_identities VALUES (?,?,?,?,?)').run(m.documentId,'public',m.slug,m.contentKey,m.publicPath);
  db.prepare('INSERT INTO editorial_documents VALUES (?,?,?,?,?,?,?)').run(m.documentId,m.generation,m.revisionSha256,m.reviewId,'approved',m.reviewPlanSha256,reviewPlanJson);
  db.prepare('INSERT INTO editorial_reviews VALUES (?,?,?,?,?,?,?,?)').run(m.reviewId,m.documentId,'approved',m.revisionSha256,m.reviewPlanSha256,evidenceJson,'reviewer',m.reviewedAt);
  db.exec("INSERT INTO staff_accounts VALUES ('owner','active','owner'),('reviewer','active','reviewer')");
  const input={manifest:m,raw,receipt,pkg:p,approvalSnapshot},insert=inlineReceiptInsertSQL(input);
  assert.ok(insert.sql.length<5000);assert.ok(insert.params.includes(evidenceJson));assert.ok(!insert.sql.includes(evidenceJson));
  for(const patch of [{receipt:{...receipt,schema:'rr.inline-media-deployment-receipt.v1'}},{receipt:{...receipt,packageSha256:'f'.repeat(64)}},{receipt:{...receipt,artifacts:[]}},{approvalSnapshot:{...approvalSnapshot,evidenceJson:'{}'}}])assert.throws(()=>inlineReceiptInsertSQL({...input,...patch}));
  for(const [change,restore] of [
   ["UPDATE editorial_documents SET generation=3","UPDATE editorial_documents SET generation=2"],
   ["UPDATE editorial_documents SET status='draft'","UPDATE editorial_documents SET status='approved'"],
   ["UPDATE editorial_reviews SET evidence_json='{}'","UPDATE editorial_reviews SET evidence_json="+ "'"+evidenceJson.replaceAll("'","''")+"'"],
   ["UPDATE staff_accounts SET status='disabled' WHERE id='reviewer'","UPDATE staff_accounts SET status='active'"],
   ["UPDATE editorial_release_identities SET target='premium'","UPDATE editorial_release_identities SET target='public'"],
   ["UPDATE staff_accounts SET role='reviewer' WHERE id='owner'","UPDATE staff_accounts SET role='owner' WHERE id='owner'"]]){
    db.exec(change);assert.equal(db.prepare(insert.sql).all(...insert.params).length,0);db.exec(restore);
  }
  assert.equal(db.prepare(insert.sql).get(...insert.params).receipt_sha256,insert.hash);
  assert.throws(()=>db.prepare(insert.sql).all(...insert.params));
  assert.throws(()=>db.exec('UPDATE editorial_inline_deployment_receipts SET observed_at=0'));
  assert.throws(()=>db.exec('DELETE FROM editorial_inline_deployment_receipts'));
  assert.throws(()=>db.exec('INSERT OR REPLACE INTO editorial_inline_deployment_receipts SELECT * FROM editorial_inline_deployment_receipts'));
  assert.equal(db.prepare('SELECT status FROM editorial_documents').get().status,'approved');
 }finally{db.close()}
});

test('registration accepts an exact descendant on main but not changed artifacts or an unrelated branch',()=>{
 const root=mkdtempSync(join(tmpdir(),'rr-inline-registration-'));
 try{
  git(root,['init','-q']);git(root,['config','user.name','Synthetic Test']);git(root,['config','user.email','test@example.invalid']);
  const empty=git(root,['write-tree']),initial=git(root,['commit-tree',empty,'-m','Initial']);
  git(root,['update-ref','HEAD',initial]);
  for(let i=0;i<files.length;i++){
   const f=files[i];mkdirSync(join(root,f.destination.split('/').slice(0,-1).join('/')),{recursive:true});
   writeFileSync(join(root,f.destination),packageFiles[i].data);
   const blob=git(root,['hash-object','-w','--no-filters','--',f.destination]);
   git(root,['update-index','--add','--cacheinfo','100644,'+blob+','+f.destination]);
  }
  const approvedTree=git(root,['write-tree']),merge=git(root,['commit-tree',approvedTree,'-p',initial,'-m','Merged release']);
  const later=git(root,['commit-tree',approvedTree,'-p',merge,'-m','Later deployment']);
  const unrelated=git(root,['commit-tree',approvedTree,'-p',initial,'-m','Unrelated']);
  const changed=git(root,['commit-tree',empty,'-p',later,'-m','Removed artifacts']);
  git(root,['update-ref','refs/remotes/origin/main',later]);
  checkRegistrationCommit(root,merge,merge,files);
  checkRegistrationCommit(root,merge,later,files);
  assert.throws(()=>checkRegistrationCommit(root,merge,unrelated,files));
  assert.throws(()=>checkRegistrationCommit(root,merge,changed,files));
  git(root,['update-ref','refs/remotes/origin/main',changed]);
  assert.throws(()=>checkRegistrationCommit(root,merge,changed,files),/exact reviewed release blobs/);
 }finally{rmSync(root,{recursive:true,force:true})}
});

test('registration submits bounded parameters only to pinned D1 endpoint, refuses bad response and redirects',async()=>{
 const hash='a'.repeat(64),input={hash,sql:'SELECT ?',params:["private ' evidence "+'z'.repeat(35000)]},token='synthetic-test-token';
 const response={ok:true,status:200,json:async()=>({success:true,result:[{success:true,results:[{receipt_sha256:hash}]}]})};
 const ok=async(url,opts)=>{assert.equal(url,'https://api.cloudflare.com/client/v4/accounts/dd1f027f6ec1fecff734b6f69b7b9579/d1/database/39ba5a22-af4f-4556-861d-2fc0514794d7/query');assert.equal(opts.redirect,'error');assert.equal(opts.method,'POST');assert.equal(opts.headers.Authorization,'Bearer '+token);assert.deepEqual(JSON.parse(opts.body),{sql:input.sql,params:input.params});return response};
 assert.equal(await submitInlineReceipt(input,token,ok),hash);
 for(const bad of [{ok:false,status:403},{...response,json:async()=>({success:false})},{...response,json:async()=>({success:true,result:[{success:true,results:[]}]})},{...response,json:async()=>({success:true,result:[{success:true,results:[{receipt_sha256:'wrong'}]}]})}])await assert.rejects(()=>submitInlineReceipt(input,token,async()=>bad));
 await assert.rejects(()=>submitInlineReceipt(input,token,async()=>{throw Error(token)}),e=>!e.message.includes(token));
 const config={name:'rr-staff-staging',vars:{APP_MODE:'staff',APP_ORIGIN:'https://admin-staging.ruleandratio.in'},d1_databases:[{binding:'DB',database_name:'rr-staff-staging',database_id:'39ba5a22-af4f-4556-861d-2fc0514794d7'}]};
 verifyRegistrationConfig(config);
 assert.throws(()=>verifyRegistrationConfig({...config,d1_databases:[{...config.d1_databases[0],database_id:'other'}]}));
 assert.throws(()=>verifyRegistrationConfig({...config,account_id:'other'}));
});
