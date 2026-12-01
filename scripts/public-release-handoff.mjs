import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {git,run,ensure,bytes,parseManifest,validatePublicRelease,liveRow,verifyOrigin,releaseBranch} from './public-release-bridge.mjs';

const repo='MrLluminati/ruleandratio',apiRoot='repos/'+repo;
const oid=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
export function verifyCommit({base,head,parents,diff,tree,expectedBlob,destination}){
 ensure(oid(base)&&oid(head)&&head!==base&&parents===head+' '+base,'Release must be one commit directly on current main');
 ensure(diff==='A\t'+destination,'Release must add exactly one publication file');
 ensure(tree==='100644 blob '+expectedBlob+'\t'+destination&&oid(expectedBlob),'Release tree does not contain the exact reviewed regular file');
}
export function verifyPR(pr,{head,base,branch,draftAllowed=false}){
 ensure(pr?.state==='open'&&pr.head?.repo?.full_name===repo&&pr.base?.repo?.full_name===repo&&pr.head.ref===branch&&pr.head.sha===head&&pr.base.ref==='main'&&pr.base.sha===base&&pr.changed_files===1&&!pr.merged,'PR identity, base or head does not match the validated release');
 if(!draftAllowed)ensure(pr.draft===false&&pr.mergeable===true&&pr.mergeable_state==='clean','PR must be ready, mergeable and clean');
 return pr.number;
}
export function verifyCI(runs,jobs,{head,branch,prNumber}){
 // Require the newest pull_request Build run for this exact branch/head.
 const run=runs.filter(r=>r.head_sha===head&&r.head_branch===branch&&r.event==='pull_request'&&r.pull_requests?.some(p=>p.number===prNumber)).sort((a,b)=>b.id-a.id)[0];
 ensure(run&&run.status==='completed'&&run.conclusion==='success','Latest matching PR Build run has not passed');
 ensure(jobs.every(j=>j.conclusion==='success'&&j.status==='completed')&&['build','windows-security'].every(name=>jobs.some(j=>j.name===name)),'Required Build jobs have not passed');
 return run.id;
}
function gh(root,route,args=[]){
 const raw=run('gh',['api','--hostname','github.com',route,...args],root);
 try{return JSON.parse(raw)}catch{throw Error('GitHub API response could not be parsed')}
}
const refresh=root=>{verifyOrigin(root);git(root,['fetch','origin','main']);return git(root,['rev-parse','origin/main'])};
function remoteHead(root,ref){
 const value=git(root,['ls-remote','--heads','origin',ref]);
 if(!value)return null;
 const [head,name,...extra]=value.split(/\s+/);
 ensure(!extra.length&&name===ref&&oid(head),'Unexpected remote release ref');
 return head;
}
function checkLocal(root,branch,base,identity,candidate){
 const head=git(root,['rev-parse','refs/heads/'+branch]);
 verifyCommit({base,head,parents:git(root,['rev-list','--parents','-n','1',head]),diff:git(root,['diff','--name-status','--no-renames',base,head,'--']),tree:git(root,['ls-tree',head,'--',identity.destination]),expectedBlob:createHash('sha1').update('blob '+candidate.length+'\0').update(candidate).digest('hex'),destination:identity.destination});
 ensure(git(root,['show','-s','--format=%B',head])==='Prepare public release: '+identity.slug,'Unexpected release commit message');
 return head;
}
async function main(){
 const [manifestPath,candidatePath,mode,arg,...extra]=process.argv.slice(2);
 ensure(manifestPath&&candidatePath&&!extra.length&&(mode==='--open-pr'&&arg==='--authorize-public-push'||mode==='--check-merge'&&/^[1-9][0-9]{0,9}$/.test(arg??'')),'Usage: node scripts/public-release-handoff.mjs <manifest> <candidate> --open-pr --authorize-public-push OR --check-merge <PR number>');
 const root=git(process.cwd(),['rev-parse','--show-toplevel']);
 const mbytes=bytes(resolve(manifestPath)),candidate=bytes(resolve(candidatePath)),m=parseManifest(mbytes);
 const verify=()=>validatePublicRelease(mbytes,candidate,liveRow(root,m.releaseId),{preparePR:true});
 const checked=await verify();
 const branch=releaseBranch(checked.identity,m.artifactSha256),ref='refs/heads/'+branch;
 const base=refresh(root),head=checkLocal(root,branch,base,checked.identity,candidate);
 // Authenticated GitHub CLI access; never read or print its token.
 run('gh',['auth','status','--hostname','github.com'],root);
 const expected={head,base,branch};
 if(mode==='--open-pr'){
  const existing=remoteHead(root,ref);
  ensure(!existing||existing===head,'Remote branch exists with different bytes; no overwrite');
  await verify();
  ensure(refresh(root)===base&&checkLocal(root,branch,base,checked.identity,candidate)===head,'Base or local branch changed');
  if(!existing){
   // Empty expected ref is an atomic create-only lease; cannot replace an existing branch.
   git(root,['push','--no-follow-tags','--force-with-lease='+ref+':','origin',head+':'+ref]);
  }
  ensure(remoteHead(root,ref)===head,'Remote branch does not match the approved candidate');
  await verify();
  ensure(refresh(root)===base,'Main changed after push; do not open PR');
  const found=gh(root,apiRoot+'/pulls?state=open&head='+encodeURIComponent('MrLluminati:'+branch)+'&base=main');
  ensure(Array.isArray(found)&&found.length<=1,'Ambiguous existing release PR');
  let pr=found[0];
  if(!pr)pr=gh(root,apiRoot+'/pulls',['--method','POST','-f','head='+branch,'-f','base=main','-f','title=Public release: '+checked.identity.slug,'-f','body=Reviewed publication candidate. Artifact SHA-256: '+m.artifactSha256+'. Revalidate approval, exact diff and CI immediately before merge.','-F','draft=true']);
  // API creation response may omit changed_files; load authoritative PR detail.
  ensure(Number.isSafeInteger(pr.number)&&pr.number>0,'PR number unavailable');
  pr=gh(root,apiRoot+'/pulls/'+pr.number);
  verifyPR(pr,{...expected,draftAllowed:true});
  console.log('Public branch verified; PR:', 'https://github.com/'+repo+'/pull/'+pr.number, 'draft:',pr.draft);
  console.log('No merge performed. Branch and PR content are public; preview deployments may also be public.');
 }else{
  const prNumber=Number(arg),pr=gh(root,apiRoot+'/pulls/'+prNumber);
  ensure(pr.number===prNumber,'PR number mismatch');
  verifyPR(pr,expected);
  ensure(remoteHead(root,ref)===head,'Remote release branch changed');
  const runs=gh(root,apiRoot+'/actions/workflows/build.yml/runs?event=pull_request&head_sha='+head+'&per_page=100').workflow_runs;
  ensure(Array.isArray(runs),'Build runs unavailable');
  const matching=runs.filter(r=>r.head_sha===head&&r.head_branch===branch&&r.event==='pull_request'&&r.pull_requests?.some(p=>p.number===prNumber)).sort((a,b)=>b.id-a.id)[0];
  ensure(matching&&Number.isSafeInteger(matching.id)&&Number.isSafeInteger(matching.run_attempt),'No exact PR Build run');
  const jobs=gh(root,apiRoot+'/actions/runs/'+matching.id+'/attempts/'+matching.run_attempt+'/jobs?per_page=100');
  ensure(jobs.total_count===jobs.jobs?.length,'Incomplete CI jobs response');
  const build=verifyCI(runs,jobs.jobs,{head,branch,prNumber});
  await verify();
  ensure(refresh(root)===base&&remoteHead(root,ref)===head,'Base or remote head changed during checks');
  verifyPR(gh(root,apiRoot+'/pulls/'+prNumber),expected);
  console.log('Pre-merge checks passed:', 'https://github.com/'+repo+'/pull/'+prNumber,'head:',head,'base:',base,'Build run:',build);
  console.log('Read-only check; not a merge authorisation token. Do not merge if approval, base, head or CI changes. Separate administrator decision required.');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Public release handoff failed:',e.message);console.error('If a push was already accepted, the branch may exist publicly; inspect before retrying. No merge was requested.');process.exitCode=1});
