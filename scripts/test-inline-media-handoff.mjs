import {test} from 'node:test';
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
