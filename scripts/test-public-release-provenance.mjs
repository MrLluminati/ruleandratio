import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildProof,publicationRoute} from './build-public-provenance.mjs';
import {mergedPR,canonicalDeployment,verifyProof,privateReceiptPath} from './public-release-provenance.mjs';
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
 try{assert.throws(()=>privateReceiptPath(root,join(root,'receipt.json')));assert.throws(()=>privateReceiptPath(root,join(scratch,'receipt.txt')));assert.equal(privateReceiptPath(root,join(scratch,'receipt.json')),join(scratch,'receipt.json'))}finally{rmSync(scratch,{recursive:true,force:true})}
});
