import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {ensure,sha,git,npmRun,staffD1,liveRow,parseManifest,validatePublicRelease,verifyOrigin,parseLocalConfig} from './public-release-bridge.mjs';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {publicCandidate} from '../studio/release-contract.mjs';
import {projectInfo,canonicalDeployment,verifyLive} from './public-release-provenance.mjs';
import {loadInlineCatalogueRelease,verifyInlineCatalogueTrees,verifyInlineCatalogueLive} from './inline-member-catalogue.mjs';
import {loadFeaturedCatalogueRelease} from './featured-member-catalogue.mjs';

const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const oid=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const q=value=>"CAST(X'"+Buffer.from(String(value),'utf8').toString('hex')+"' AS TEXT)";
const project='ruleandratio';
export function memberConfig(config){
 ensure(config.name==='rr-members-staging'&&config.vars?.APP_MODE==='member'&&config.vars?.APP_ORIGIN==='https://account-staging.ruleandratio.in'&&config.vars?.PUBLIC_SITE_ORIGIN==='https://ruleandratio.in'&&config.d1_databases?.length===1&&config.d1_databases[0].binding==='DB'&&config.d1_databases[0].database_name==='rr-members-staging'&&config.d1_databases[0].database_id==='76ee8d45-b917-4b2b-81ac-acceb7c1b1b1','Expected pinned member staging configuration');
 if(config.account_id!==undefined)ensure(config.account_id==='dd1f027f6ec1fecff734b6f69b7b9579','Unexpected member Cloudflare account');
}
export function memberD1(root,sql){
 memberConfig(parseLocalConfig(readFileSync(join(root,'studio/wrangler.member.jsonc'),'utf8')));
 const raw=npmRun('npx',['wrangler@4.169.1','d1','execute','DB','--remote','--config','studio/wrangler.member.jsonc','--json','--command',sql],root);
 let result;try{result=JSON.parse(raw)}catch{throw Error('Could not parse member D1 result')}
 ensure(Array.isArray(result)&&result.length===1&&result[0].success===true&&Array.isArray(result[0].results),'Member D1 operation failed');
 return result[0].results;
}
export function receiptBinding(m,manifestBytes,row){
 ensure(row&&typeof row.receipt_json==='string'&&Buffer.byteLength(row.receipt_json)<=256*1024&&digest(row.receipt_sha256)&&sha(Buffer.from(row.receipt_json))===row.receipt_sha256,'Staff deployment receipt digest mismatch');
 const r=JSON.parse(row.receipt_json);
 ensure(r?.schema==='rr.public-deployment-receipt.v1'&&r.state==='observed-deployed'&&r.releaseId===m.releaseId&&row.release_id===m.releaseId&&r.contractSha256===sha(manifestBytes)&&r.artifactSha256===m.artifactSha256&&r.publicPath===m.publicPath&&r.project===project&&oid(r.mergeCommit)&&r.mergeCommit===row.merge_commit&&uuid(r.deployment?.id)&&r.deployment.id===row.deployment_id&&digest(r.htmlSha256)&&digest(r.proofSha256)&&Number.isSafeInteger(row.observed_at)&&Math.floor(Date.parse(r.observedAt)/1000)===row.observed_at&&row.observed_at>=m.preparedAt&&row.observed_at<=Math.floor(Date.now()/1000),'Receipt does not bind exact reviewed public release');
 return r;
}
export function catalogueRecord(m,receiptHash,deployment,commit,live,observed){
 ensure(m.target==='public'&&uuid(m.documentId)&&m.contentKey==='rr-'+m.documentId&&typeof m.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(m.slug)&&!['editorial-workflow-test','premium-workflow-test'].includes(m.slug)&&!m.slug.startsWith('rr-test-'),'Not an eligible public publication');
 ensure(typeof m.title==='string'&&m.title.trim()&&m.title.length<=300&&['article','judgment','statute','news','research'].includes(m.kind)&&typeof m.publicPath==='string'&&/^\/(news|judgments|bare-acts(?:\/acts)?|procedures|research|education|institutions)\/[a-z0-9-]+\/$/.test(m.publicPath)&&m.publicPath.endsWith('/'+m.slug+'/'),'Invalid public metadata');
 ensure(digest(m.artifactSha256)&&digest(receiptHash)&&oid(commit)&&uuid(deployment.id)&&digest(live.htmlSha256)&&digest(live.proofSha256)&&Number.isSafeInteger(observed)&&observed>=0,'Invalid live deployment evidence');
 return {content_key:m.contentKey,title:m.title,kind:m.kind,public_path:m.publicPath,artifact_sha256:m.artifactSha256,deployment_commit:commit,deployment_id:deployment.id,html_sha256:live.htmlSha256,proof_sha256:live.proofSha256,staff_receipt_sha256:receiptHash,observed_at:observed};
}
export function insertSQL(record){
 const keys=['content_key','title','kind','public_path','artifact_sha256','deployment_commit','deployment_id','html_sha256','proof_sha256','staff_receipt_sha256','observed_at'];
 return 'INSERT INTO member_public_catalogue_sync('+keys.join(',')+') VALUES('+keys.map(k=>q(record[k])).join(',')+') RETURNING content_key';
}
export function existingState(record,rows){
 if(!rows.length)return 'new';
 ensure(rows.length===1,'Conflicting catalogue identities');
 const r=rows[0];
 ensure(r.content_key===record.content_key&&r.public_path===record.public_path&&r.title===record.title&&r.kind===record.kind&&r.access_level==='public'&&r.status==='published'&&r.managed_key===record.content_key&&r.managed_path===record.public_path&&r.managed_title===record.title&&r.managed_kind===record.kind&&r.artifact_sha256===record.artifact_sha256&&r.has_premium===0,'Existing catalogue record differs or is unmanaged/withdrawn; manual review required');
 return 'already-synced';
}
function existing(root,r){
 return existingState(r,memberD1(root,`SELECT c.*,s.content_key AS managed_key,s.public_path AS managed_path,s.title AS managed_title,s.kind AS managed_kind,s.artifact_sha256,EXISTS(SELECT 1 FROM member_premium_content p WHERE p.content_key=c.content_key) AS has_premium FROM member_content_catalog c LEFT JOIN member_public_catalogue_sync s ON s.content_key=c.content_key WHERE c.content_key=${q(r.content_key)} OR c.public_path=${q(r.public_path)}`));
}
async function loadRelease(root,id,prior){
 const row=liveRow(root,id),manifestBytes=Buffer.from(row.contract_json);
 const contract=JSON.parse(row.contract_json);
 ensure(contract?.releaseId===id&&row.release_id===id&&row.contract_sha256===sha(manifestBytes),'Requested release does not match the staff contract');
 if(contract.schema==='rr.inline-media-preparation.v1')return loadInlineCatalogueRelease(root,manifestBytes,prior);
 if(contract.schema==='rr.media-preparation.v1')return loadFeaturedCatalogueRelease(root,manifestBytes,prior);
 ensure(contract.schema==='rr.release.v1','Unsupported release contract for member catalogue synchronisation');
 const m=parseManifest(manifestBytes);
 const draft=await inspectDraft(row.kind,row.content);
 const candidate=Buffer.from(publicCandidate({kind:row.kind},draft,{created_at:row.review_created},JSON.parse(row.evidence_json),m.preparedAt),'utf8');
 const checked=await validatePublicRelease(manifestBytes,candidate,row,{preparePR:true});
 const receipts=staffD1(root,`SELECT receipt_sha256,release_id,deployment_id,merge_commit,observed_at,receipt_json FROM editorial_public_deployment_receipts WHERE release_id=${q(id)} ORDER BY observed_at DESC,receipt_sha256 LIMIT 1`);
 ensure(receipts.length===1,'No verified staff deployment receipt for this release');
 const receipt=receiptBinding(m,manifestBytes,receipts[0]);
 return {m,checked,candidate,receipt,receiptHash:receipts[0].receipt_sha256,manifestHash:sha(manifestBytes),source:'standard'};
}
// No automatic replay after an uncertain write. Read the existing guarded
// catalogue identity once, and distinguish a reconciled result from a known insert.
export async function completeCatalogueSync({record,mode,getState,revalidate,insert}){
 ensure(['--check','--apply'].includes(mode),'Invalid catalogue sync mode');
 const state=await getState();
 ensure(['new','already-synced'].includes(state),'Invalid catalogue state');
 await revalidate();
 if(mode==='--check'||state==='already-synced'){
  const current=await getState();
  ensure(current===state,'Catalogue changed during verification; repeat the read-only check');
  return {outcome:state==='new'?'eligible':'already-synced',contentKey:record.content_key};
 }
 try{
  const rows=await insert();
  ensure(Array.isArray(rows)&&rows.length===1&&rows[0].content_key===record.content_key,'Catalogue insert did not return expected identity');
 }catch{
  // A transport error may occur after the atomic insert has committed. The
  // normal existingState guard must confirm exact public identity and artifact.
  // Never retry the insert in this execution, even if readback finds no row.
  let observed;
  try{observed=await getState()}catch{throw Error('Catalogue write outcome uncertain; inspect ledger before retrying')}
  ensure(observed==='already-synced','Catalogue write not confirmed; inspect ledger before retrying');
  return {outcome:'reconciled',contentKey:record.content_key};
 }
 ensure(await getState()==='already-synced','Catalogue readback failed; inspect ledger before retrying');
 return {outcome:'inserted',contentKey:record.content_key};
}

// Trusted operator entry point, not a network API or a receipt-import interface.
export async function synchronisePublicCatalogue(root,id,mode,{expectedReceiptHash}={}){
 ensure(uuid(id)&&['--check','--apply'].includes(mode),'Invalid release ID or sync mode');
 ensure(expectedReceiptHash===undefined||digest(expectedReceiptHash),'Invalid expected registered receipt hash');
 verifyOrigin(root);
 const release=await loadRelease(root,id),{m,checked,candidate,receipt,receiptHash,manifestHash}=release;
 ensure(expectedReceiptHash===undefined||receiptHash===expectedReceiptHash,'Newest registered staff receipt differs from acknowledged receipt; repeat read-only verification');
 git(root,['fetch','origin','main']);
 const token=process.env.RR_PAGES_READ_TOKEN,info=await projectInfo(project,token),commit=info.canonical_deployment?.deployment_trigger?.metadata?.commit_hash;
 ensure(oid(commit),'Production commit unavailable');
 const deployment=canonicalDeployment(info,project,commit);
 git(root,['merge-base','--is-ancestor',commit,'origin/main']);
 git(root,['merge-base','--is-ancestor',receipt.mergeCommit,commit]);
 if(release.source==='inline'||release.source==='featured')verifyInlineCatalogueTrees(root,release,commit);
 else{
  const blob=createHash('sha1').update('blob '+candidate.length+'\0').update(candidate).digest('hex');
  for(const ref of [receipt.mergeCommit,commit])ensure(git(root,['ls-tree',ref,'--',checked.identity.destination])==='100644 blob '+blob+'\t'+checked.identity.destination,'Approved source bytes missing or changed in production history');
 }
 const live=(release.source==='inline'||release.source==='featured')?await verifyInlineCatalogueLive(release,deployment,commit):await verifyLive(deployment,commit,m.publicPath,m.artifactSha256);
 const record=catalogueRecord(m,receiptHash,deployment,commit,live,Math.floor(Date.now()/1000));
 return completeCatalogueSync({record,mode,getState:()=>existing(root,record),insert:()=>memberD1(root,insertSQL(record)),revalidate:async()=>{
 const again=await loadRelease(root,id,release);
 ensure(again.source===release.source&&again.manifestHash===manifestHash&&again.receiptHash===receiptHash&&again.candidate.equals(candidate),'Staff release or receipt changed');
 ensure(JSON.stringify(deployment)===JSON.stringify(canonicalDeployment(await projectInfo(project,token),project,commit)),'Canonical deployment changed during sync');
 }});
}
async function main(){
 const args=process.argv.slice(2),root=git(process.cwd(),['rev-parse','--show-toplevel']);
 if(args.length===1&&args[0]==='--inventory'){
  const staff=staffD1(root,'SELECT (SELECT COUNT(*) FROM editorial_public_deployment_receipts) AS staff_receipts,(SELECT COUNT(*) FROM editorial_inline_deployment_receipts) AS inline_staff_receipts,(SELECT COUNT(*) FROM editorial_featured_deployment_receipts) AS featured_staff_receipts');
  const member=memberD1(root,"SELECT (SELECT COUNT(*) FROM member_public_catalogue_sync) AS managed_publications,(SELECT COUNT(*) FROM member_content_catalog WHERE access_level='public' AND status='published') AS public_catalogue,(SELECT COUNT(*) FROM member_content_catalog WHERE access_level='premium') AS premium_catalogue");
  console.log(JSON.stringify({staff:staff[0],member:member[0]}));return;
 }
 const [id,mode,...extra]=args;
 ensure(uuid(id)&&['--check','--apply'].includes(mode)&&!extra.length,'Usage: node scripts/public-member-catalogue-sync.mjs <release-id> --check|--apply OR --inventory');
 const result=await synchronisePublicCatalogue(root,id,mode);
 const messages={'inserted':'Verified public publication synced to member staging catalogue.','already-synced':'Exact publication already synced; no changes.','eligible':'Public publication verified; eligible for catalogue insertion. No changes.','reconciled':'Exact publication confirmed after uncertain insertion; no retry performed.'};
 console.log(messages[result.outcome]);
 console.log('No premium body, entitlement, bookmark or collection was written.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Public member catalogue sync failed:',e.message);console.error('If a database operation was accepted, inspect the catalogue before retrying.');process.exitCode=1});
