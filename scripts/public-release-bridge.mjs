import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,mkdtempSync,readdirSync,lstatSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join,sep,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {parseDocument} from 'yaml';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {releaseIdentity,releaseContract,publicCandidate} from '../studio/release-contract.mjs';

export const sha=b=>createHash('sha256').update(b).digest('hex');
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
export const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
const clean=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
export const bytes=p=>{ensure(lstatSync(p).isFile()&&lstatSync(p).size<=1000000,'Input must be a regular file of at most 1 MB');return readFileSync(p)};
export const git=(cwd,args)=>run('git',args,cwd);
// These credentials are used by the parent verifier's scoped HTTPS requests only.
// Never let Git, gh, npm, Wrangler or their descendants inherit them, including
// on Windows where environment variable names are case-insensitive. Wrangler
// retains its own separately configured authentication; this is not a sandbox.
const parentOnlyCredentials=new Set(['RR_PAGES_READ_TOKEN','RR_ACCESS_CLIENT_ID','RR_ACCESS_CLIENT_SECRET','RR_D1_WRITE_TOKEN']);
export function releaseChildEnvironment(env=process.env){
 return Object.fromEntries(Object.entries(env).filter(([key])=>!parentOnlyCredentials.has(key.toUpperCase())));
}
export function run(cmd,args,cwd,{inherit=false,env=process.env}={}){
 const r=spawnSync(cmd,args,{cwd,env:releaseChildEnvironment(env),shell:false,encoding:'utf8',stdio:inherit?'inherit':'pipe',maxBuffer:16*1024*1024});
 // Report only safe process status, never private SQL, subprocess output or credentials.
 ensure(!r.error&&r.status===0,cmd+' operation failed'+(r.error?.code&&/^[A-Z0-9_]+$/.test(r.error.code)?' ('+r.error.code+')':Number.isInteger(r.status)?' (exit '+r.status+')':''));
 return r.stdout?.trim()??'';
}
export function parseManifest(raw){
 let m;try{m=JSON.parse(raw.toString('utf8'))}catch{throw Error('Invalid manifest JSON')}
 ensure(m&&m.schema==='rr.release.v1'&&m.state==='prepared-not-published'&&m.target==='public'&&uuid(m.releaseId),'Only a prepared public release manifest is accepted');
 return m;
}
export async function validatePublicRelease(manifestBytes,candidateBytes,row,{preparePR=false,now=Math.floor(Date.now()/1000)}={}){
 const m=parseManifest(manifestBytes);
 ensure(row&&row.contract_json===manifestBytes.toString('utf8')&&row.contract_sha256===sha(manifestBytes),'Manifest does not match the private release record');
 ensure(row.release_id===m.releaseId&&row.document_id===m.documentId&&row.reserved_target==='public'&&row.status==='approved'&&row.current_review_id===m.reviewId&&row.current_revision_hash===m.revisionSha256&&row.generation===m.generation&&row.release_generation===m.generation&&row.release_revision===m.revisionSha256&&row.release_review===m.reviewId&&row.release_actor===m.requestedBy&&row.release_created===m.preparedAt,'Release approval is stale or invalid');
 ensure(row.reviewer_status==='active'&&['owner','admin','reviewer'].includes(row.reviewer_role)&&row.requester_status==='active'&&['owner','admin'].includes(row.requester_role),'Reviewer or requesting administrator is no longer authorised');
 const d={id:row.document_id,kind:row.kind,status:row.status,generation:row.generation,current_review_id:row.current_review_id,current_revision_hash:row.current_revision_hash,review_plan_hash:row.review_plan_hash};
 const r={id:row.review_id,document_id:row.review_document,decision:row.decision,revision_hash:row.review_revision,review_plan_hash:row.review_plan,created_at:row.review_created};
 const draft=await inspectDraft(d.kind,row.content);
 const plan=JSON.parse(row.review_plan_json),ev=JSON.parse(row.evidence_json);
 ensure(Array.isArray(plan)&&plan.length&&sha(JSON.stringify(plan))===d.review_plan_hash&&clean(ev.reviewerName,200)&&clean(ev.summary,4000)&&Array.isArray(ev.checks)&&ev.checks.length===plan.length&&plan.every((label,i)=>ev.checks[i]?.label===label&&clean(ev.checks[i]?.note,4000))&&Array.isArray(ev.sources)&&ev.sources.length===draft.sources.length&&draft.sources.every(s=>ev.sources.some(e=>e.key===s.key&&clean(e.note,4000))),'Current review evidence is incomplete');
 ensure(Number.isSafeInteger(m.preparedAt)&&m.preparedAt<=now,'Invalid preparation timestamp');
 const identity=releaseIdentity(d,draft,'public');
 ensure(identity.contentKey===row.reserved_key&&identity.slug===row.reserved_slug&&identity.publicPath===row.reserved_path,'Reserved identity mismatch');
 const artifact=Buffer.from(publicCandidate(d,draft,r,ev,m.preparedAt),'utf8');
 ensure(artifact.equals(candidateBytes)&&sha(candidateBytes)===m.artifactSha256,'Candidate bytes do not match the reviewed artifact');
 const reconstructed=releaseContract({releaseId:m.releaseId,identity,document:d,draft,review:r,evidenceHash:sha(row.evidence_json),candidateHash:sha(artifact),actorId:row.release_actor,now:m.preparedAt});
 ensure(JSON.stringify(reconstructed)===JSON.stringify(m),'Release provenance mismatch');
 if(preparePR){
  ensure(ev.releaseScope==='public-release','This approval is restricted or legacy. A fresh explicit public-publication review is required for a PR branch.');
  ensure(!['editorial-workflow-test','premium-workflow-test','testing-image-upload','image-test-2'].includes(identity.slug)&&!identity.slug.startsWith('rr-test-'),'Reserved staging test content cannot be pushed or prepared for a public PR');
 }
 return {manifest:m,identity,scope:ev.releaseScope==='public-release'?'public-release':'restricted'};
}
// Invoke the npm JavaScript entry point directly on Windows instead of shell-concatenating arguments.
export function npmRun(name,args,cwd,options={}){
 if(process.platform!=='win32')return run(name,args,cwd,options);
 ensure(['npm','npx'].includes(name),'Unexpected package manager');
 const paths=run('where.exe',[name+'.cmd'],cwd).split(/\r?\n/);
 const cli=paths.map(p=>join(dirname(p),'node_modules','npm','bin',name+'-cli.js')).find(p=>existsSync(p));
 ensure(cli,'Cannot locate npm CLI beside Windows shim');
 return run(process.execPath,[cli,...args],cwd,options);
}
export function releaseBranch(identity,artifactHash){
 ensure(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(identity.slug)&&/^[a-f0-9]{64}$/.test(artifactHash),'Invalid public release identity');
 return 'rr-release/'+identity.slug+'-'+artifactHash.slice(0,16);
}
export function verifyOrigin(root){
 for(const args of [['remote','get-url','origin'],['remote','get-url','--push','origin']]){
  ensure(/^https:\/\/github\.com\/MrLluminati\/ruleandratio(?:\.git)?$/i.test(git(root,args)),'Unexpected repository origin');
 }
}
export const releaseRowQuery=id=>`SELECT c.id AS release_id,c.document_id,c.contract_json,c.contract_sha256,c.generation AS release_generation,c.revision_hash AS release_revision,c.review_id AS release_review,c.requested_by AS release_actor,c.created_at AS release_created,i.content_key AS reserved_key,i.slug AS reserved_slug,i.target AS reserved_target,i.public_path AS reserved_path,d.kind,d.status,d.generation,d.current_review_id,d.current_revision_hash,d.review_plan_hash,d.review_plan_json,v.content,r.id AS review_id,r.document_id AS review_document,r.decision,r.revision_hash AS review_revision,r.review_plan_hash AS review_plan,r.created_at AS review_created,r.evidence_json,a.status AS reviewer_status,a.role AS reviewer_role,b.status AS requester_status,b.role AS requester_role FROM editorial_release_contracts c JOIN editorial_release_identities i ON i.document_id=c.document_id JOIN editorial_documents d ON d.id=c.document_id JOIN editorial_revisions v ON v.document_id=d.id AND v.sha256=d.current_revision_hash JOIN editorial_reviews r ON r.id=d.current_review_id AND r.document_id=d.id JOIN staff_accounts a ON a.id=r.reviewer_id JOIN staff_accounts b ON b.id=c.requested_by WHERE c.id='${id}'`;
// Windows PowerShell 5.1 may prepend a UTF-8 BOM to local JSON config files.
// Do not normalize signed manifests, candidate bytes, or stored receipt JSON.
export function parseLocalConfig(raw){return JSON.parse(raw.replace(/^\uFEFF/,''))}
export function staffD1(root,sql){
 const config=parseLocalConfig(readFileSync(join(root,'studio/wrangler.staff.jsonc'),'utf8'));
 ensure(config.name==='rr-staff-staging'&&config.vars?.APP_MODE==='staff'&&config.vars?.APP_ORIGIN==='https://admin-staging.ruleandratio.in'&&config.d1_databases?.length===1&&config.d1_databases[0].binding==='DB'&&config.d1_databases[0].database_name==='rr-staff-staging'&&config.d1_databases[0].database_id==='39ba5a22-af4f-4556-861d-2fc0514794d7','Expected staff staging config');
 if(config.account_id!==undefined)ensure(config.account_id==='dd1f027f6ec1fecff734b6f69b7b9579','Unexpected staff Cloudflare account');
 const args=['wrangler@4.169.1','d1','execute','DB','--remote','--config','studio/wrangler.staff.jsonc','--json','--command'];
 const output=npmRun('npx',[...args,sql],root);
 let result;try{result=JSON.parse(output)}catch{throw Error('Could not parse private D1 verification result')}
 ensure(Array.isArray(result)&&result.length===1&&result[0].success===true&&Array.isArray(result[0].results),'Staff D1 operation did not return a verified result');
 return result[0].results;
}
export function liveRow(root,id){
 ensure(uuid(id),'Invalid release ID');
 const rows=staffD1(root,releaseRowQuery(id));
 ensure(rows.length===1,'Current release record unavailable');
 return rows[0];
}
function walk(dir){
 if(!existsSync(dir))return [];
 return readdirSync(dir).flatMap(name=>{const p=join(dir,name),s=lstatSync(p);ensure(!s.isSymbolicLink(),'Unexpected symlink in content or output');return s.isDirectory()?walk(p):[p]});
}
export function checkCollision(root,identity){
 const destination=join(root,identity.destination);
 ensure(!existsSync(destination),'Candidate destination already exists');
 for(const dir of ['src/content/articles','src/content/statutes']){
  for(const file of walk(join(root,dir))){
   const name=file.split(sep).pop();
   ensure(name.toLowerCase()!==identity.slug.toLowerCase()+'.md'&&name.toLowerCase()!==identity.slug.toLowerCase()+'.json','Existing publication filename collision');
   if(dir.endsWith('articles')&&!name.endsWith('.md'))continue;
   if(dir.endsWith('statutes')&&!name.endsWith('.json'))continue;
   const raw=readFileSync(file,'utf8');let data;
   if(name.endsWith('.json'))data=JSON.parse(raw);
   else{const m=raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);ensure(m,'Existing article metadata cannot be inspected');const doc=parseDocument(m[1],{uniqueKeys:true});ensure(!doc.errors.length,'Existing article metadata invalid');data=doc.toJS({maxAliasCount:20})}
   ensure(typeof data?.slug!=='string'||data.slug.toLowerCase()!==identity.slug.toLowerCase(),'Existing publication slug collision, including drafts');
  }
 }
 ensure(!existsSync(join(root,'dist',identity.publicPath.slice(1),'index.html'))&&!existsSync(join(root,'dist',identity.publicPath.slice(1).replace(/\/$/,'')+'.html')),'Existing generated route collision');
 return destination;
}
async function main(){
 const [manifestPath,candidatePath,flag,...extra]=process.argv.slice(2);
 ensure(manifestPath&&candidatePath&&!extra.length&&(!flag||flag==='--prepare-pr'),'Usage: node scripts/public-release-bridge.mjs <manifest.json> <candidate.md/json> [--prepare-pr]');
 const root=git(process.cwd(),['rev-parse','--show-toplevel']),preparePR=flag==='--prepare-pr';
 const manifestBytes=bytes(resolve(manifestPath)),candidateBytes=bytes(resolve(candidatePath)),m=parseManifest(manifestBytes);
 const verify=()=>validatePublicRelease(manifestBytes,candidateBytes,liveRow(root,m.releaseId),{preparePR});
 const checked=await verify();
 // Use the configured origin only after verifying it is this project's repository.
 verifyOrigin(root);
 git(root,['fetch','origin','main']);
 const base=git(root,['rev-parse','origin/main']);
 const scratch=mkdtempSync(join(tmpdir(),'rr-release-')),work=join(scratch,'work');
 let attached=false;
 const env={...process.env,PUBLIC_RR_INDEXING:'false',PUBLIC_RR_SITE_URL:'',RR_TEST_BROWSER:'0'};
 // Do not forward deployment credentials to the isolated build process.
 for(const key of Object.keys(env))if(/CLOUDFLARE|CF_API|GITHUB_TOKEN|GH_TOKEN|RAZORPAY|AUTH0|MEMBER_CLIENT_SECRET/i.test(key))delete env[key];
 const build=(...args)=>npmRun('npm',args,work,{inherit:true,env});
 try{
  git(root,['worktree','add','--detach',work,base]);attached=true;
  checkCollision(work,checked.identity);
  build('install','--no-audit','--no-fund');
  build('run','build');
  const destination=checkCollision(work,checked.identity);
  writeFileSync(destination,candidateBytes,{flag:'wx'});
  build('run','build');
  ensure(existsSync(join(work,'dist',checked.identity.publicPath.slice(1),'index.html')),'Candidate route was not generated');
  build('run','test:publishing');
  build('run','build');
  ensure(existsSync(join(work,'dist',checked.identity.publicPath.slice(1),'index.html')),'Candidate route was not generated after tests');
  ensure(sha(readFileSync(destination))===m.artifactSha256,'Candidate changed during build');
  await verify();
  git(root,['fetch','origin','main']);
  ensure(git(root,['rev-parse','origin/main'])===base,'Main changed during validation; rerun from latest base');
  if(preparePR){
   const branch=releaseBranch(checked.identity,m.artifactSha256);
   git(work,['switch','-c',branch]);
   git(work,['add','--',checked.identity.destination]);
   ensure(git(work,['diff','--cached','--name-only'])===checked.identity.destination,'Unexpected staged files');
   ensure(git(work,['rev-parse',':'+checked.identity.destination])===git(work,['hash-object','--no-filters','--',checked.identity.destination]),'Git filters changed candidate bytes');
   git(work,['commit','-m','Prepare public release: '+checked.identity.slug]);
   ensure(git(work,['rev-parse','HEAD:'+checked.identity.destination])===git(work,['hash-object','--no-filters','--',checked.identity.destination]),'Committed bytes differ from candidate');
   console.log('Local release branch:',branch,'commit:',git(work,['rev-parse','HEAD']));
   console.log('Not pushed. Revalidate approval and base before any separately authorised push/PR. A preview deployment may be public.');
  }else console.log('Local-only preview validation passed; no release branch created.');
  console.log('Release:',m.releaseId,'base:',base,'artifact:',m.artifactSha256,'scope:',checked.scope);
 }finally{
  if(attached){try{git(root,['worktree','remove','--force',work]);attached=false}catch{console.error('Isolated worktree cleanup failed:',work)}}
  if(!attached)rmSync(scratch,{recursive:true,force:true});
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Public release validation failed:',e.message);process.exitCode=1});
