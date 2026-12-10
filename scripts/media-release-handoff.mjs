import {parseCatalogueHandoffFlags,registerReceiptAndHandoff} from './receipt-catalogue-handoff.mjs';
import {publicationFetch} from './publication-access.mjs';
import {resolve} from 'node:path';
import {existsSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {git,run,ensure,verifyOrigin,bytes,sha} from './public-release-bridge.mjs';
import {parseMediaPreparation,verifyLiveMedia,regenerateLiveMedia} from './media-release-preparation.mjs';
import {child,privateParent,makePackage,verifyPackage} from './media-release-package.mjs';
import {repository,oid,publicMediaGuard,releaseFiles,mediaBranch,checkMediaCommit,verifyMediaPR,checkPublicImageResponse} from './media-handoff-contract.mjs';
import {verifyCI} from './public-release-handoff.mjs';
import {verifyCloudflareCheck} from './inline-media-handoff-contract.mjs';
import {checkRegistrationCommit,recordVerifiedFeaturedReceipt,registrationToken} from './inline-deployment-registration.mjs';
import {canonicalDeployment,projectInfo,verifyLive,privateReceiptPath} from './public-release-provenance.mjs';

const api='repos/'+repository;
const gh=(root,route,args=[])=>JSON.parse(run('gh',['api','--hostname','github.com',route,...args],root));
const refresh=root=>{verifyOrigin(root);git(root,['fetch','origin','main']);return git(root,['rev-parse','origin/main'])};
function remoteHead(root,ref){
 const value=git(root,['ls-remote','--heads','origin',ref]);if(!value)return null;
 const [head,name,...extra]=value.split(/\s+/);ensure(oid(head)&&name===ref&&!extra.length,'Unexpected remote ref');return head;
}
function ci(root,head,branch,number,record=false){
 const runs=gh(root,api+'/actions/workflows/build.yml/runs?event=pull_request&head_sha='+head+'&per_page=100').workflow_runs;
 ensure(Array.isArray(runs),'Build runs unavailable');
 const latest=runs.filter(r=>r.head_sha===head&&r.head_branch===branch&&r.event==='pull_request'&&r.pull_requests?.some(p=>p.number===number)).sort((a,b)=>b.id-a.id)[0];
 ensure(latest&&Number.isSafeInteger(latest.id)&&Number.isSafeInteger(latest.run_attempt),'No exact PR Build run');
 const jobs=gh(root,api+'/actions/runs/'+latest.id+'/attempts/'+latest.run_attempt+'/jobs?per_page=100');
 ensure(jobs.total_count===jobs.jobs?.length,'Incomplete CI job list');
 const build={run:verifyCI(runs,jobs.jobs,{head,branch,prNumber:number}),attempt:latest.run_attempt};
 if(record){
  const checks=gh(root,api+'/commits/'+head+'/check-runs?filter=all&per_page=100');
  ensure(checks.total_count===checks.check_runs?.length,'Incomplete commit check list');
  build.cloudflareCheck=verifyCloudflareCheck(checks.check_runs,head);
 }
 return build;
}
async function fetchImage(origin,artifact){
 const url=origin+'/'+artifact.destination.slice(7);
 const r=await publicationFetch(url,{accept:'image/webp'});
 ensure(r.status===200&&r.body,'Public image did not return HTTP 200');
 const reader=r.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;ensure(total<=artifact.bytes,'Public image exceeds approved length');chunks.push(value)}}finally{await reader.cancel()}
 return checkPublicImageResponse(Buffer.concat(chunks),r.headers,artifact);
}
async function main(){
 const [manifestPath,packagePath,mode,confirmation,arg,projectName,receiptPath,...flags]=process.argv.slice(2);
 const {record,syncCatalogue,remaining:extra}=parseCatalogueHandoffFlags(flags,{allowRecord:mode==='--verify-deployment'});
 ensure(manifestPath&&packagePath&&/^[a-f0-9]{64}$/.test(confirmation??'')&&!extra.length&&(
  mode==='--open-pr'&&arg==='--authorize-public-push'&&!projectName&&!receiptPath||
  mode==='--check-merge'&&/^[1-9][0-9]{0,9}$/.test(arg??'')&&!projectName&&!receiptPath||
  mode==='--verify-deployment'&&/^[1-9][0-9]{0,9}$/.test(arg??'')&&projectName&&receiptPath
 ),'Usage: media:handoff -- <manifest> <package> --open-pr <package SHA-256> --authorize-public-push OR --check-merge <package SHA-256> <PR> OR --verify-deployment <package SHA-256> <PR> <Pages-project> <private-receipt.json> [--record [--sync-catalogue]]');
 const writeToken=record?registrationToken():null;
 if(record)delete process.env.RR_D1_WRITE_TOKEN;
 const root=resolve(git(process.cwd(),['rev-parse','--show-toplevel']));verifyOrigin(root);
 const raw=bytes(resolve(manifestPath)),m=parseMediaPreparation(raw);publicMediaGuard(m);
 const dir=child(privateParent(root,'media-packages'),packagePath,m.releaseId);
 const checked=await verifyLiveMedia(root,raw),generated=await regenerateLiveMedia(root,checked),p=makePackage(raw,checked,generated);
 verifyPackage(dir,p);ensure(p.packageSha256===confirmation,'Exact confirmed package SHA-256 required');
 const files=releaseFiles(p,m),branch=mediaBranch(m,p),ref='refs/heads/'+branch;
 const verify=async()=>{const current=await verifyLiveMedia(root,raw);verifyPackage(dir,p);return current};
 const base=refresh(root);
 run('gh',['auth','status','--hostname','github.com'],root);
 if(mode==='--verify-deployment'){
  const number=Number(arg),pr=gh(root,api+'/pulls/'+number),head=pr.head?.sha;
  verifyMediaPR(pr,{head,branch,number,merged:true});
  ensure(oid(head),'Invalid merged PR head');
  const commit=pr.merge_commit_sha,target=privateReceiptPath(root,receiptPath);
  ensure(!existsSync(target),'Private deployment receipt already exists');
  git(root,['merge-base','--is-ancestor',commit,'origin/main']);
  git(root,['fetch','origin','refs/pull/'+number+'/head']);ensure(git(root,['rev-parse','FETCH_HEAD'])===head,'Merged PR head mismatch');
  const parent=git(root,['rev-list','--parents','-n','1',head]).split(' ')[1];
  checkMediaCommit(root,head,parent,files);checkMediaCommit(root,commit,parent,files);
  const build=ci(root,head,branch,number,record),token=process.env.RR_PAGES_READ_TOKEN;
  const project=await projectInfo(projectName,token);
  const deploymentCommit=record?project.canonical_deployment?.deployment_trigger?.metadata?.commit_hash:commit;
  ensure(oid(deploymentCommit),'Canonical deployment commit unavailable');
  const deployment=canonicalDeployment(project,projectName,deploymentCommit);
  if(record){refresh(root);checkRegistrationCommit(root,commit,deploymentCommit,files)}
  const page=await verifyLive(deployment,deploymentCommit,m.publicPath,files[0].sha256),images=[];
  for(const f of files.slice(1)){
   const immutable=await fetchImage(deployment.url,f),canonical=await fetchImage('https://ruleandratio.in',f);
   images.push({path:'/'+f.destination.slice(7),immutable,canonical});
  }
  const current=await verify();
  ensure(JSON.stringify(deployment)===JSON.stringify(canonicalDeployment(await projectInfo(projectName,token),projectName,deploymentCommit)),'Canonical deployment changed during verification');
  const finalPR=gh(root,api+'/pulls/'+number);
  verifyMediaPR(finalPR,{head,branch,number,merged:true});
  ensure(finalPR.merge_commit_sha===commit,'Merged commit changed during verification');
  if(record){
   ensure(JSON.stringify(ci(root,head,branch,number,true))===JSON.stringify(build),'CI changed during deployment verification');
   refresh(root);checkRegistrationCommit(root,commit,deploymentCommit,files);
  }
  const receipt={schema:record?'rr.media-deployment-receipt.v2':'rr.media-deployment-receipt.v1',...(record?{deploymentCommit}:{}),state:'observed-deployed',releaseId:m.releaseId,preparationSha256:sha(raw),packageSha256:p.packageSha256,revisionSha256:m.revisionSha256,reviewId:m.reviewId,publicPath:m.publicPath,prNumber:number,prHead:head,mergeCommit:commit,ci:build,project:projectName,deployment,artifacts:p.receipt.artifacts,...page,images,observedAt:new Date().toISOString()};
  writeFileSync(target,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Verified canonical production article, both exact WebP responses and cache headers. Private receipt saved outside repository.');
  if(record){
   const result=await registerReceiptAndHandoff({root,id:m.releaseId,expectedHash:sha(JSON.stringify(receipt)),syncCatalogue,register:()=>recordVerifiedFeaturedReceipt(root,{manifest:m,raw,receipt,pkg:p,approvalSnapshot:current.approvalSnapshot},writeToken)});
   if(result.catalogueOutcome==='not-confirmed')process.exitCode=2;
   if(result.catalogueOutcome==='not-requested')console.log('Historical observation only. No editorial publication status or member catalogue changes performed.');
  }else console.log('Historical observation only. No D1 or member catalogue changes performed.');
  return;
 }
 const head=git(root,['rev-parse',ref]);
 checkMediaCommit(root,head,base,files);
 ensure(git(root,['show','-s','--format=%B',head])==='Prepare public media release: '+m.slug,'Unexpected release commit message');
 const expected={base,head,branch};
 if(mode==='--open-pr'){
  const existing=remoteHead(root,ref);ensure(!existing||existing===head,'Remote branch exists with different bytes; no overwrite');
  await verify();ensure(refresh(root)===base&&git(root,['rev-parse',ref])===head,'Base or branch changed');
  checkMediaCommit(root,head,base,files);
  // Explicit public push is irreversible disclosure; create-only lease prevents overwriting.
  if(!existing)git(root,['push','--no-follow-tags','--force-with-lease='+ref+':','origin',head+':'+ref]);
  ensure(remoteHead(root,ref)===head,'Remote branch differs');
  await verify();ensure(refresh(root)===base,'Main changed after push; do not open PR');
  const found=gh(root,api+'/pulls?state=open&head='+encodeURIComponent('MrLluminati:'+branch)+'&base=main');
  ensure(Array.isArray(found)&&found.length<=1,'Ambiguous release PR');
  let pr=found[0];
  if(!pr)pr=gh(root,api+'/pulls',['--method','POST','-f','head='+branch,'-f','base=main','-f','title=Public media release: '+m.slug,'-f','body=Reviewed three-file publication. Package SHA-256: '+p.packageSha256+'. Verify approval, exact Git diff and CI before merge.','-F','draft=true']);
  ensure(Number.isSafeInteger(pr.number)&&pr.number>0,'PR number unavailable');
  pr=gh(root,api+'/pulls/'+pr.number);verifyMediaPR(pr,{...expected,draftAllowed:true});
  console.log('Public branch and draft PR verified:', 'https://github.com/'+repository+'/pull/'+pr.number);
  console.log('No merge performed. Branch, PR and preview content may be public.');
 }else{
  const number=Number(arg);
  verifyMediaPR(gh(root,api+'/pulls/'+number),{...expected,number});
  ensure(remoteHead(root,ref)===head,'Remote release branch changed');
  const build=ci(root,head,branch,number);
  await verify();ensure(refresh(root)===base&&remoteHead(root,ref)===head,'Base or remote head changed during checks');
  verifyMediaPR(gh(root,api+'/pulls/'+number),{...expected,number});
  ensure(JSON.stringify(ci(root,head,branch,number))===JSON.stringify(build),'CI changed during checks');
  console.log('Media pre-merge checks passed:', 'https://github.com/'+repository+'/pull/'+number,'head:',head,'base:',base,'CI:',build.run);
  console.log('Read-only check; no merge. Separate administrator decision; use squash merge on unchanged base/head.');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Public media handoff failed:',e.message);console.error('If a public push was accepted, its contents may already be public. No merge requested.');process.exitCode=1});
