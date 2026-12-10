import {parseCatalogueHandoffFlags,registerReceiptAndHandoff} from './receipt-catalogue-handoff.mjs';
import {publicationFetch} from './publication-access.mjs';
import {createHash} from 'node:crypto';
import {resolve,relative,isAbsolute} from 'node:path';
import {writeFileSync,realpathSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {git,run,ensure,bytes,sha,parseManifest,validatePublicRelease,liveRow,staffD1,verifyOrigin,releaseBranch} from './public-release-bridge.mjs';
import {verifyCommit,verifyCI} from './public-release-handoff.mjs';
import {proofPath} from './build-public-provenance.mjs';

const repo='MrLluminati/ruleandratio',origin='https://ruleandratio.in',account='dd1f027f6ec1fecff734b6f69b7b9579';
const oid=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function mergedPR(pr,{number,branch}){
 ensure(pr?.number===number&&pr.state==='closed'&&pr.merged===true&&pr.merged_at&&pr.draft===false&&pr.base?.repo?.full_name===repo&&pr.base.ref==='main'&&pr.head?.repo?.full_name===repo&&pr.head.ref===branch&&pr.changed_files===1&&oid(pr.head.sha)&&oid(pr.merge_commit_sha),'Expected merged single-file release PR');
 return {head:pr.head.sha,commit:pr.merge_commit_sha};
}
export function canonicalDeployment(project,name,commit){
 const d=project?.canonical_deployment,meta=d?.deployment_trigger?.metadata,cfg=project?.source?.config;
 ensure(project?.name===name&&project.production_branch==='main'&&project.source?.type==='github'&&cfg?.owner?.toLowerCase()==='mrlluminati'&&cfg?.repo_name?.toLowerCase()==='ruleandratio'&&project.domains?.includes('ruleandratio.in'),'Pages project identity mismatch');
 ensure(typeof d?.id==='string'&&/^[a-f0-9-]{36}$/.test(d.id)&&d.project_id===project.id&&d.project_name===name&&d.environment==='production'&&d.is_skipped===false&&d.latest_stage?.name==='deploy'&&d.latest_stage.status==='success'&&meta?.branch==='main'&&meta.commit_hash===commit&&meta.commit_dirty===false,'Exact merged commit is not the successful canonical production deployment');
 const u=new URL(d.url);
 ensure(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.pathname==='/'&&!u.search&&!u.hash&&new RegExp('^[a-f0-9]+\\.'+name+'\\.pages\\.dev$').test(u.hostname),'Unexpected immutable deployment URL');
 return {id:d.id,url:u.origin,projectId:project.id,endedOn:d.latest_stage.ended_on};
}
export function verifyProof(proof,{commit,path,artifactSha256,html}){
 ensure(proof?.schema==='rr.public-build.v1'&&proof.commit===commit&&proof.branch==='main'&&digest(proof.homepageSha256),'Production build provenance mismatch');
 const entry=path==='/'?{htmlSha256:proof.homepageSha256}:proof.publications?.[path];
 ensure(entry&&digest(entry.htmlSha256)&&(path==='/'||entry.artifactSha256===artifactSha256)&&sha(html)===entry.htmlSha256,'Served HTML or source artifact does not match build provenance');
 return entry.htmlSha256;
}
async function fetchBytes(url,{token,json=false}={}){
 const response=token?await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000),headers:{'Cache-Control':'no-cache',Authorization:'Bearer '+token}}):await publicationFetch(url);
 ensure(response.status===200,'Verification endpoint did not return HTTP 200');
 ensure(response.headers.get('content-type')?.includes(json?'application/json':'text/html'),'Unexpected verification response type');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;ensure(size<=8*1024*1024,'Verification response exceeds limit');chunks.push(value)}}finally{await reader.cancel()}
 return Buffer.concat(chunks);
}
const json=raw=>JSON.parse(raw.toString('utf8'));
function gh(root,route){return JSON.parse(run('gh',['api','--hostname','github.com',route],root))}
export async function projectInfo(name,token){
 ensure(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)&&name.length<=63,'Invalid Pages project name');
 ensure(typeof token==='string'&&token.length>0,'Set RR_PAGES_READ_TOKEN locally (Pages Read only)');
 const r=json(await fetchBytes('https://api.cloudflare.com/client/v4/accounts/'+account+'/pages/projects/'+name,{token,json:true}));
 ensure(r.success===true&&r.result,'Pages API verification failed');return r.result;
}
export async function verifyLive(deployment,commit,path,artifactSha256){
 const proofA=await fetchBytes(deployment.url+proofPath,{json:true}),proofB=await fetchBytes(origin+proofPath,{json:true});
 ensure(proofA.equals(proofB),'Production and immutable deployment provenance differ');
 const pageA=await fetchBytes(deployment.url+path),pageB=await fetchBytes(origin+path);
 ensure(pageA.equals(pageB),'Production and immutable deployment HTML differ');
 return {proofSha256:sha(proofA),htmlSha256:verifyProof(json(proofA),{commit,path,artifactSha256,html:pageB})};
}
function checkCommit(root,commit,identity,candidate){
 const parents=git(root,['rev-list','--parents','-n','1',commit]),base=parents.split(' ')[1];
 const blob=createHash('sha1').update('blob '+candidate.length+'\0').update(candidate).digest('hex');
 verifyCommit({base,head:commit,parents,diff:git(root,['diff','--name-status','--no-renames',base,commit,'--']),tree:git(root,['ls-tree',commit,'--',identity.destination]),expectedBlob:blob,destination:identity.destination});
}
export function privateReceiptPath(root,path){
 const full=resolve(path),parent=realpathSync(resolve(full,'..')),target=resolve(parent,full.split(/[\\/]/).pop());
 const inside=relative(realpathSync(root),target);
 ensure(inside.startsWith('..'+(process.platform==='win32'?'\\':'/'))||isAbsolute(inside),'Receipt must be outside the repository');
 ensure(target.endsWith('.json'),'Receipt must be a JSON file');return target;
}
// Encode SQL literals, never interpolate raw strings or private review notes.
const sqlText=value=>"CAST(X'"+Buffer.from(String(value),'utf8').toString('hex')+"' AS TEXT)";
export function receiptInsertSQL(m,receipt,manifestBytes){
 const raw=JSON.stringify(receipt),hash=sha(Buffer.from(raw)),observed=Math.floor(Date.parse(receipt.observedAt)/1000);
 ensure(receipt.releaseId===m.releaseId&&receipt.contractSha256===sha(manifestBytes)&&receipt.artifactSha256===m.artifactSha256&&receipt.publicPath===m.publicPath&&oid(receipt.mergeCommit)&&Number.isSafeInteger(observed)&&Number.isSafeInteger(m.generation),'Receipt does not bind release');
 const q=sqlText;
 // The caller must have just verified the live deployment; this is not a receipt-import interface.
 // Recheck all current approval references and active roles atomically with the audit insert.
 return {hash,sql:`INSERT INTO editorial_public_deployment_receipts(receipt_sha256,release_id,deployment_id,merge_commit,observed_at,receipt_json)
 SELECT ${q(hash)},c.id,${q(receipt.deployment.id)},${q(receipt.mergeCommit)},${observed},${q(raw)}
 FROM editorial_release_contracts c
 JOIN editorial_release_identities i ON i.document_id=c.document_id
 JOIN editorial_documents d ON d.id=c.document_id
 JOIN editorial_reviews r ON r.id=d.current_review_id AND r.document_id=d.id
 JOIN staff_accounts a ON a.id=r.reviewer_id
 JOIN staff_accounts b ON b.id=c.requested_by
 WHERE c.id=${q(m.releaseId)} AND c.contract_sha256=${q(receipt.contractSha256)}
 AND c.contract_json=${q(manifestBytes.toString('utf8'))} AND c.document_id=${q(m.documentId)}
 AND c.generation=${m.generation} AND d.generation=c.generation
 AND c.revision_hash=${q(m.revisionSha256)} AND d.current_revision_hash=c.revision_hash
 AND c.review_id=${q(m.reviewId)} AND d.current_review_id=c.review_id
 AND d.status='approved' AND r.decision='approved' AND r.revision_hash=c.revision_hash
 AND d.review_plan_hash=${q(m.reviewPlanSha256)} AND r.review_plan_hash=d.review_plan_hash
 AND json_extract(r.evidence_json,'$.releaseScope')='public-release'
 AND i.target='public' AND i.slug=${q(m.slug)} AND i.content_key=${q(m.contentKey)} AND i.public_path=${q(m.publicPath)}
 AND a.status='active' AND a.role IN ('owner','admin','reviewer')
 AND b.status='active' AND b.role IN ('owner','admin')
 RETURNING receipt_sha256`};
}
async function main(){
 const args=process.argv.slice(2);
 if(args[0]==='--check-site'){
  ensure(args.length===2,'Usage: node scripts/public-release-provenance.mjs --check-site <Pages-project>');
  const name=args[1],token=process.env.RR_PAGES_READ_TOKEN,project=await projectInfo(name,token);
  const commit=project.canonical_deployment?.deployment_trigger?.metadata?.commit_hash;
  ensure(oid(commit),'Production commit unavailable');
  const deployment=canonicalDeployment(project,name,commit);
  const root=git(process.cwd(),['rev-parse','--show-toplevel']);
  verifyOrigin(root);git(root,['fetch','origin','main']);git(root,['merge-base','--is-ancestor',commit,'origin/main']);
  const result=await verifyLive(deployment,commit,'/',null);
  ensure(JSON.stringify(deployment)===JSON.stringify(canonicalDeployment(await projectInfo(name,token),name,commit)),'Canonical deployment changed during verification');
  console.log('Production homepage provenance verified:',commit,'deployment:',deployment.id,'HTML SHA-256:',result.htmlSha256);
  return;
 }
 const [manifestPath,candidatePath,prArg,projectName,receiptPath,...flags]=args;
 const {record,syncCatalogue,remaining:extra}=parseCatalogueHandoffFlags(flags);
 ensure(manifestPath&&candidatePath&&/^[1-9][0-9]{0,9}$/.test(prArg??'')&&projectName&&receiptPath&&!extra.length,'Usage: node scripts/public-release-provenance.mjs <manifest> <candidate> <PR-number> <Pages-project> <private-receipt.json> [--record [--sync-catalogue]]');
 const root=git(process.cwd(),['rev-parse','--show-toplevel']),mbytes=bytes(resolve(manifestPath)),candidate=bytes(resolve(candidatePath)),m=parseManifest(mbytes);
 const verify=()=>validatePublicRelease(mbytes,candidate,liveRow(root,m.releaseId),{preparePR:true});
 const checked=await verify(),target=privateReceiptPath(root,receiptPath);
 ensure(!existsSync(target),'Private receipt file already exists');
 verifyOrigin(root);
 const number=Number(prArg),branch=releaseBranch(checked.identity,m.artifactSha256),api='repos/'+repo;
 const pr=gh(root,api+'/pulls/'+number),{head,commit}=mergedPR(pr,{number,branch});
 git(root,['fetch','origin','main']);
 git(root,['merge-base','--is-ancestor',commit,'origin/main']);
 // Only squash/fast-forward single-parent, one-file merges are accepted.
 checkCommit(root,commit,checked.identity,candidate);
 git(root,['fetch','origin','refs/pull/'+number+'/head']);
 ensure(git(root,['rev-parse','FETCH_HEAD'])===head,'Merged PR head mismatch');
 checkCommit(root,head,checked.identity,candidate);
 const runs=gh(root,api+'/actions/workflows/build.yml/runs?event=pull_request&head_sha='+head+'&per_page=100').workflow_runs;
 ensure(Array.isArray(runs),'Missing PR CI evidence');
 const latest=runs.filter(r=>r.head_sha===head&&r.head_branch===branch&&r.event==='pull_request'&&r.pull_requests?.some(p=>p.number===number)).sort((a,b)=>b.id-a.id)[0];
 ensure(latest&&Number.isSafeInteger(latest.id)&&Number.isSafeInteger(latest.run_attempt),'Missing exact PR CI run');
 const jobs=gh(root,api+'/actions/runs/'+latest.id+'/attempts/'+latest.run_attempt+'/jobs?per_page=100');
 ensure(jobs.total_count===jobs.jobs?.length,'Incomplete CI jobs');
 const ciRun=verifyCI(runs,jobs.jobs,{head,branch,prNumber:number});
 const token=process.env.RR_PAGES_READ_TOKEN;
 const deployment=canonicalDeployment(await projectInfo(projectName,token),projectName,commit);
 const verified=await verifyLive(deployment,commit,m.publicPath,m.artifactSha256);
 await verify();
 const final=canonicalDeployment(await projectInfo(projectName,token),projectName,commit);
 ensure(JSON.stringify(deployment)===JSON.stringify(final),'Canonical deployment changed during verification');
 const receipt={schema:'rr.public-deployment-receipt.v1',state:'observed-deployed',releaseId:m.releaseId,contractSha256:sha(mbytes),artifactSha256:m.artifactSha256,publicPath:m.publicPath,prNumber:number,prHead:head,mergeCommit:commit,ciRun,ciAttempt:latest.run_attempt,project:projectName,deployment,...verified,observedAt:new Date().toISOString()};
 writeFileSync(target,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log('Verified production release; private receipt saved outside repository.');
 if(record){
  const {sql,hash}=receiptInsertSQL(m,receipt,mbytes);
  const result=await registerReceiptAndHandoff({root,id:m.releaseId,expectedHash:hash,syncCatalogue,register:()=>{
   const rows=staffD1(root,sql);
   ensure(rows.length===1&&rows[0].receipt_sha256===hash,'Audit insert rejected by current approval guard');
   return rows[0].receipt_sha256;
  }});
  if(result.catalogueOutcome==='not-confirmed')process.exitCode=2;
  if(result.catalogueOutcome==='not-requested')console.log('No editorial publication status or member catalogue changed.');
 }else{
  console.log('No database changes requested.');
  console.log('No editorial publication status or member catalogue changed.');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Deployment provenance verification failed:',e.message);process.exitCode=1});
