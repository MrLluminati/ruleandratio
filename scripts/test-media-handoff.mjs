import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {git,sha} from './public-release-bridge.mjs';
import {blobHash,publicMediaGuard,releaseFiles,mediaBranch,verifyMediaCommit,checkMediaCommit,verifyMediaPR,checkPublicImageResponse,repository} from './media-handoff-contract.mjs';

const manifest={slug:'reviewed-example',destination:'src/content/articles/reviewed-example.md',target:'public'};
const artifacts=[Buffer.from('Reviewed article\n'),Buffer.from('featured fixture'),Buffer.from('thumbnail fixture')];
const destinations=[manifest.destination,'public/media/featured-'+sha(artifacts[1])+'.webp','public/media/thumbnail-'+sha(artifacts[2])+'.webp'];
const p={packageSha256:'c'.repeat(64),files:artifacts.map((data,i)=>({destination:destinations[i],data})),receipt:{testOnly:false,artifacts:artifacts.map((b,i)=>({destination:destinations[i],sha256:sha(b),bytes:b.length}))}};
const files=releaseFiles(p,manifest),base='a'.repeat(40),head='b'.repeat(40),branch=mediaBranch(manifest,p);
const parents=head+' '+base,diff=files.map(f=>'A\t'+f.destination).join('\n'),tree=files.map(f=>'100644 blob '+f.blob+'\t'+f.destination).join('\n');
test('strict media release paths and synthetic guard',()=>{
 assert.equal(files.length,3);assert.equal(branch,'rr-media-release/reviewed-example-'+p.packageSha256.slice(0,16));
 for(const slug of ['testing-image-upload','rr-test-example','editorial-workflow-test','premium-workflow-test']){
  const m={...manifest,slug,destination:'src/content/articles/'+slug+'.md'};
  assert.throws(()=>publicMediaGuard(m),/Synthetic test/);
  assert.throws(()=>mediaBranch(m,p),/Synthetic test/);
 }
 assert.throws(()=>publicMediaGuard({...manifest,destination:'../private.md'}),/identity/);
 assert.throws(()=>releaseFiles({...p,receipt:{...p.receipt,testOnly:true}},manifest),/non-test/);
 assert.throws(()=>releaseFiles({...p,files:[...p.files.slice(0,2),{...p.files[2],data:Buffer.from('tampered')}]},manifest),/binding/);
});
test('exact parent, additions and blob modes are mandatory',()=>{
 const input={base,head,parents,diff,tree,files};verifyMediaCommit(input);
 for(const patch of [{parents:parents+' '+head},{diff:diff+'\nA\tprivate.json'},{diff:diff.replace('A\t','M\t')},{tree:tree.replace('100644','120000')},{tree:tree.replace(files[1].blob,'d'.repeat(40))},{tree:tree.split('\n').slice(1).join('\n')}])assert.throws(()=>verifyMediaCommit({...input,...patch}));
});
test('real Git commit is verified using exact blobs independently of checkout CRLF filters',()=>{
 const root=mkdtempSync(join(tmpdir(),'rr-media-git-test-'));
 try{
  git(root,['init','-q']);git(root,['config','user.name','Synthetic Test']);git(root,['config','user.email','test@example.invalid']);git(root,['config','core.autocrlf','true']);
  const empty=git(root,['write-tree']),first=git(root,['commit-tree',empty,'-m','Fixture base']);git(root,['update-ref','HEAD',first]);
  for(const [i,f] of files.entries()){
   mkdirSync(join(root,f.destination.split('/').slice(0,-1).join('/')),{recursive:true});
   writeFileSync(join(root,f.destination),artifacts[i]);const blob=git(root,['hash-object','-w','--no-filters','--',f.destination]);
   assert.equal(blob,blobHash(artifacts[i]));git(root,['update-index','--add','--cacheinfo','100644,'+blob+','+f.destination]);
  }
  const actual=git(root,['commit-tree',git(root,['write-tree']),'-p',first,'-m','Fixture release']);
  checkMediaCommit(root,actual,first,files);
  assert.throws(()=>checkMediaCommit(root,actual,first,files.map((f,i)=>i===1?{...f,blob:'d'.repeat(40)}:f)),/exact reviewed/);
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('PR identity and ready/merged state are checked independently',()=>{
 const repo={full_name:repository},pr={number:7,state:'open',merged:false,draft:false,mergeable:true,mergeable_state:'clean',changed_files:3,base:{ref:'main',sha:base,repo},head:{ref:branch,sha:head,repo}};
 const expected={base,head,branch,number:7};
 assert.equal(verifyMediaPR(pr,expected),7);
 assert.equal(verifyMediaPR({...pr,draft:true},{...expected,draftAllowed:true}),7);
 for(const patch of [{number:8},{changed_files:4},{draft:true},{merged:true},{mergeable_state:'blocked'},{base:{...pr.base,sha:head}},{head:{...pr.head,repo:{full_name:'other/repo'}}}])assert.throws(()=>verifyMediaPR({...pr,...patch},expected));
 const merged={...pr,state:'closed',merged:true,merged_at:'2026-12-05T00:00:00Z',merge_commit_sha:'e'.repeat(40)};
 assert.equal(verifyMediaPR(merged,{...expected,merged:true}),7);assert.throws(()=>verifyMediaPR({...merged,merge_commit_sha:'bad'},{...expected,merged:true}));
});
test('served WebP bytes, type and immutable cache headers must all match',()=>{
 const headers=new Headers({'content-type':'image/webp','cache-control':'public, max-age=31536000, immutable, no-transform','x-content-type-options':'nosniff'}),body=artifacts[1],f=files[1];
 assert.equal(checkPublicImageResponse(body,headers,f).sha256,f.sha256);
 assert.throws(()=>checkPublicImageResponse(Buffer.from('wrong'),headers,f),/bytes differ/);
 for(const [name,value] of [['content-type','text/html'],['cache-control','public,max-age=300'],['cache-control','public,max-age=31536000,immutable,no-transform,private'],['x-content-type-options','none']]){
  const h=new Headers(headers);h.set(name,value);assert.throws(()=>checkPublicImageResponse(body,h,f));
 }
});
