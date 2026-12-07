import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {guide,stageEnvironment,enteredPath,externalManifest} from './guided-inline-release.mjs';

const manifest={releaseId:'12345678-1234-4234-8234-123456789abc',slug:'ordinary-article'};
const path='private manifest.json',directory='private package',digest='a'.repeat(64),receipt='private receipt.json';
const pkg={directory,packageSha256:digest,artifacts:[{destination:'src/content/articles/ordinary-article.md',bytes:100,sha256:digest},{destination:'public/media/featured-'+digest+'.webp',bytes:200,sha256:digest}]};
function harness(answers,{fail=false}={}){
 const calls=[],logs=[];
 const deps={
  ask:async()=>{assert.ok(answers.length,'Unexpected prompt');return answers.shift()},
  log:s=>logs.push(s),
  loadManifest:async input=>{assert.equal(input,path);return {path,manifest,raw:Buffer.from('private')}},
  prepare:async()=>{calls.push(['prepare']);return pkg},
  existing:async()=>{calls.push(['existing']);return pkg},
  execute:async(...args)=>{calls.push(args);if(fail)throw Error('fixture stage failure')},
  receiptTarget:async()=>receipt
 };
 return {calls,logs,run:()=>guide(deps)};
}
test('guided preparation requires explicit local confirmation and preserves package when cancelled',async()=>{
 const cancel=harness(['1',path,'no']);assert.deepEqual(await cancel.run(),{stage:'cancelled'});assert.deepEqual(cancel.calls,[['prepare']]);
 const go=harness(['1',path,'PREPARE LOCAL']);assert.deepEqual(await go.run(),{stage:'rehearse'});
 assert.deepEqual(go.calls,[['prepare'],['rehearse',[path,directory,'--prepare-local',digest]]]);
 assert.ok(go.logs.includes('Package SHA-256: '+digest));
 const resume=harness(['2',path,'PREPARE LOCAL']);await resume.run();assert.deepEqual(resume.calls,[['existing'],['rehearse',[path,directory,'--prepare-local',digest]]]);
});
test('public disclosure is separately authorized; exact hash, no shell or merge action',async()=>{
 const denied=harness(['3',path,'yes']);assert.deepEqual(await denied.run(),{stage:'cancelled'});assert.deepEqual(denied.calls,[['existing']]);
 const accepted=harness(['3',path,'AUTHORIZE PUBLIC PUSH']);assert.deepEqual(await accepted.run(),{stage:'open-pr'});
 assert.deepEqual(accepted.calls,[['existing'],['handoff',[path,directory,'--open-pr',digest,'--authorize-public-push']]]);
 assert.ok(accepted.logs.some(s=>s.includes('irreversibly disclose')));
 const failure=harness(['3',path,'AUTHORIZE PUBLIC PUSH'],{fail:true});await assert.rejects(failure.run(),/fixture stage failure/);assert.equal(failure.calls.length,2);
});
test('premerge check validates numeric PR and never merges',async()=>{
 const bad=harness(['4',path,'12; git push']);await assert.rejects(bad.run(),/Invalid PR/);assert.deepEqual(bad.calls,[['existing']]);
 const good=harness(['4',path,'62']);assert.deepEqual(await good.run(),{stage:'check-merge'});
 assert.deepEqual(good.calls,[['existing'],['handoff',[path,directory,'--check-merge',digest,'62']]]);
});
test('verify only, explicit recording and optional historical evidence use existing handoff modes',async()=>{
 const stop=harness(['5',path,'62','yes']);assert.deepEqual(await stop.run(),{stage:'cancelled'});assert.deepEqual(stop.calls,[['existing']]);
 const observe=harness(['5',path,'62','VERIFY','']);assert.deepEqual(await observe.run(),{stage:'verify',record:false});
 assert.deepEqual(observe.calls,[['existing'],['verify',[path,directory,'--verify-deployment',digest,'62','ruleandratio',receipt],{record:false}]]);
 const record=harness(['5',path,'62','VERIFY AND RECORD','yes','123','1','456']);assert.deepEqual(await record.run(),{stage:'verify',record:true});
 assert.deepEqual(record.calls,[['existing'],['verify',[path,directory,'--verify-deployment',digest,'62','ruleandratio',receipt,'--historical-ci','123','1','456','--record'],{record:true}]]);
 const invalid=harness(['5',path,'62','VERIFY AND RECORD','yes','123','0','456']);await assert.rejects(invalid.run(),/Invalid historical CI/);assert.deepEqual(invalid.calls,[['existing']]);
});
test('receipt credentials reach only the selected verification stage',()=>{
 const base={PATH:'fixture',RR_D1_WRITE_TOKEN:'unexpected',RR_PAGES_READ_TOKEN:'unexpected'},credentials={RR_PAGES_READ_TOKEN:'read-token',RR_D1_WRITE_TOKEN:'w'.repeat(25)};
 assert.deepEqual(stageEnvironment(base,credentials,'rehearse'),{PATH:'fixture'});
 assert.deepEqual(stageEnvironment(base,credentials,'handoff'),{PATH:'fixture'});
 assert.deepEqual(stageEnvironment(base,credentials,'verify'),{PATH:'fixture',RR_PAGES_READ_TOKEN:'read-token'});
 assert.deepEqual(stageEnvironment(base,credentials,'verify',true),{PATH:'fixture',...credentials});
 assert.throws(()=>stageEnvironment(base,{},'verify'),/RR_PAGES_READ_TOKEN/);
 assert.throws(()=>stageEnvironment(base,{RR_PAGES_READ_TOKEN:'read-token'},'verify',true),/RR_D1_WRITE_TOKEN/);
});
test('literal manifest paths must point to regular external files',()=>{
 const parent=mkdtempSync(join(tmpdir(),'rr-guide-test-')),root=join(parent,'repo');
 try{
  mkdirSync(root);const outside=join(parent,'manifest space.json'),inside=join(root,'manifest.json');
  writeFileSync(outside,'{}');writeFileSync(inside,'{}');
  assert.equal(externalManifest(root,'"'+outside+'"'),resolve(outside));
  assert.throws(()=>externalManifest(root,inside),/outside the repository/);
  assert.throws(()=>enteredPath(''),/literal filesystem path/);
  assert.throws(()=>enteredPath('a\nb'),/literal filesystem path/);
 }finally{rmSync(parent,{recursive:true,force:true})}
});
test('exit does not load any manifest or perform any operation',async()=>{
 const h=harness(['0']);assert.deepEqual(await h.run(),{stage:'exit'});assert.deepEqual(h.calls,[]);
});
