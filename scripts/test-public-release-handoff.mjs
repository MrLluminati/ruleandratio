import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyCommit,verifyPR,verifyCI} from './public-release-handoff.mjs';
import {releaseBranch} from './public-release-bridge.mjs';
const base='a'.repeat(40),head='b'.repeat(40),blob='c'.repeat(40),destination='src/content/articles/fixture.md',branch=releaseBranch({slug:'fixture'},'d'.repeat(64));
const repo={full_name:'MrLluminati/ruleandratio'};
const binding={base,head,branch,prNumber:99};
test('handoff binds exact single added regular file to latest base',()=>{
 const input={base,head,parents:head+' '+base,diff:'A\t'+destination,tree:'100644 blob '+blob+'\t'+destination,expectedBlob:blob,destination};
 verifyCommit(input);
 assert.equal(branch,'rr-release/fixture-'+'d'.repeat(16));
 for(const patch of [{parents:head+' '+'e'.repeat(40)},{diff:'M\t'+destination},{diff:input.diff+'\nA\tmanifest.json'},{tree:input.tree.replace('100644','120000')},{expectedBlob:'f'.repeat(40)}]){
  assert.throws(()=>verifyCommit({...input,...patch}));
 }
 assert.throws(()=>releaseBranch({slug:'../escape'},'d'.repeat(64)));
});
test('handoff checks PR origin, exact base and head and readiness',()=>{
 const pr={number:99,state:'open',head:{repo,ref:branch,sha:head},base:{repo,ref:'main',sha:base},changed_files:1,merged:false,draft:false,mergeable:true,mergeable_state:'clean'};
 assert.equal(verifyPR(pr,binding),99);
 assert.equal(verifyPR({...pr,draft:true},{...binding,draftAllowed:true}),99);
 for(const patch of [{draft:true},{mergeable:false},{mergeable_state:'blocked'},{changed_files:2},{head:{...pr.head,sha:'f'.repeat(40)}},{base:{...pr.base,sha:'f'.repeat(40)}},{head:{...pr.head,repo:{full_name:'other/repo'}}},{state:'closed'}]){
  assert.throws(()=>verifyPR({...pr,...patch},binding));
 }
});
test('handoff rejects absent, stale, pending or failed exact PR build',()=>{
 const run={id:100,head_sha:head,head_branch:branch,event:'pull_request',pull_requests:[{number:99}],status:'completed',conclusion:'success'};
 const jobs=['build','windows-security'].map(name=>({name,status:'completed',conclusion:'success'}));
 assert.equal(verifyCI([run],jobs,binding),100);
 for(const runs of [[],[{...run,head_sha:'f'.repeat(40)}],[{...run,pull_requests:[{number:98}]}],[run,{...run,id:101,status:'in_progress',conclusion:null}],[run,{...run,id:101,conclusion:'failure'}]])assert.throws(()=>verifyCI(runs,jobs,binding));
 assert.throws(()=>verifyCI([run],jobs.slice(0,1),binding));
 assert.throws(()=>verifyCI([run],[jobs[0],{...jobs[1],conclusion:'failure'}],binding));
});
