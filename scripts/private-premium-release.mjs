import {readFileSync,writeFileSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ensure,sha,git,npmRun,liveRow,parseLocalConfig} from './public-release-bridge.mjs';
import {memberConfig,memberD1} from './public-member-catalogue-sync.mjs';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {releaseIdentity,releaseContract} from '../studio/release-contract.mjs';

const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const clean=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n;
const q=v=>"CAST(X'"+Buffer.from(String(v),'utf8').toString('hex')+"' AS TEXT)";
const fixtureDocument='dba1a1c3-c767-4bc5-bee8-3420be785c76';
export async function validatePremium(row,{stagingTest=false,now=Math.floor(Date.now()/1000)}={}){
 ensure(row&&typeof row.contract_json==='string'&&sha(Buffer.from(row.contract_json))===row.contract_sha256,'Invalid private release contract digest');
 const m=JSON.parse(row.contract_json);
 ensure(m.schema==='rr.release.v1'&&m.state==='prepared-not-published'&&m.target==='premium'&&uuid(m.releaseId)&&uuid(m.documentId)&&m.publicPath===null&&m.destination===null&&m.artifactSha256===null,'Only private premium release contracts are eligible');
 ensure(row.release_id===m.releaseId&&row.document_id===m.documentId&&row.reserved_target==='premium'&&row.status==='approved'&&row.current_review_id===m.reviewId&&row.current_revision_hash===m.revisionSha256&&row.generation===m.generation&&row.release_generation===m.generation&&row.release_revision===m.revisionSha256&&row.release_review===m.reviewId&&row.release_actor===m.requestedBy&&row.release_created===m.preparedAt,'Release approval is stale or invalid');
 ensure(row.reviewer_status==='active'&&['owner','admin','reviewer'].includes(row.reviewer_role)&&row.requester_status==='active'&&['owner','admin'].includes(row.requester_role),'Reviewer or requesting administrator is no longer authorised');
 const d={id:row.document_id,kind:row.kind,status:row.status,generation:row.generation,current_review_id:row.current_review_id,current_revision_hash:row.current_revision_hash,review_plan_hash:row.review_plan_hash};
 const r={id:row.review_id,document_id:row.review_document,decision:row.decision,revision_hash:row.review_revision,review_plan_hash:row.review_plan,created_at:row.review_created};
 const draft=await inspectDraft(d.kind,row.content),plan=JSON.parse(row.review_plan_json),ev=JSON.parse(row.evidence_json);
 ensure(ev.releaseScope==='premium-release','Fresh explicit premium-publication approval required; restricted and public reviews are not accepted');
 ensure(Array.isArray(plan)&&plan.length&&sha(JSON.stringify(plan))===d.review_plan_hash&&clean(ev.reviewerName,200)&&clean(ev.summary,4000)&&Array.isArray(ev.checks)&&ev.checks.length===plan.length&&plan.every((label,i)=>ev.checks[i]?.label===label&&clean(ev.checks[i]?.note,4000))&&Array.isArray(ev.sources)&&ev.sources.length===draft.sources.length&&draft.sources.every(s=>ev.sources.some(e=>e.key===s.key&&clean(e.note,4000))),'Current review evidence is incomplete');
 ensure(Number.isSafeInteger(m.preparedAt)&&m.preparedAt<=now,'Invalid preparation timestamp');
 const identity=releaseIdentity(d,draft,'premium');
 ensure(identity.contentKey===row.reserved_key&&identity.slug===row.reserved_slug&&row.reserved_path===null,'Reserved identity mismatch');
 const reconstructed=releaseContract({releaseId:m.releaseId,identity,document:d,draft,review:r,evidenceHash:sha(row.evidence_json),candidateHash:null,actorId:row.release_actor,now:m.preparedAt});
 ensure(JSON.stringify(reconstructed)===JSON.stringify(m),'Release provenance mismatch');
 const reserved=['editorial-workflow-test','premium-workflow-test','image-test-2'].includes(m.slug)||m.slug.startsWith('rr-test-');
 ensure(stagingTest?m.slug==='premium-workflow-test'&&m.documentId===fixtureDocument:!reserved,'Reserved test content requires the dedicated private staging-test mode');
 ensure(clean(draft.body,250000),'Invalid premium body');
 const readerMetadata={author:draft.data.author,jurisdiction:draft.data.jurisdiction,reviewer:ev.reviewerName,reviewedAt:new Date(r.created_at*1000).toISOString().slice(0,10),sources:draft.sources.map(({title,url,kind,pinpoint})=>({title,url,kind,pinpoint}))};
 return {content_key:m.contentKey,slug:m.slug,title:m.title,kind:m.kind,contract_sha256:row.contract_sha256,revision_sha256:m.revisionSha256,body_sha256:sha(Buffer.from(draft.body)),reader_metadata_json:JSON.stringify(readerMetadata),body_markdown:draft.body,staging_test:stagingTest?1:0};
}
export function premiumInsertSQL(record){
 const keys=['content_key','slug','title','kind','contract_sha256','revision_sha256','body_sha256','reader_metadata_json','body_markdown','staging_test'];
 const sql='INSERT INTO member_premium_release_ingress('+keys.join(',')+') VALUES('+keys.map(k=>q(record[k])).join(',')+');';
 // D1 statement-size limit; no splitting private content across partial writes.
 ensure(Buffer.byteLength(sql)<=90000,'Premium copy exceeds the initial private transfer size limit');
 return sql;
}
export function existingPremium(record,rows){
 if(!rows.length)return 'new';
 ensure(rows.length===1,'Conflicting premium catalogue identities');
 const r=rows[0];
 ensure(r.content_key===record.content_key&&r.title===record.title&&r.kind===record.kind&&r.access_level==='premium'&&r.public_path===null&&r.status==='published'&&r.managed_key===record.content_key&&r.slug===record.slug&&r.managed_title===record.title&&r.managed_kind===record.kind&&r.contract_sha256===record.contract_sha256&&r.revision_sha256===record.revision_sha256&&r.body_sha256===record.body_sha256&&r.reader_metadata_json===record.reader_metadata_json&&r.staging_test===record.staging_test&&typeof r.body_markdown==='string'&&sha(Buffer.from(r.body_markdown))===record.body_sha256,'Existing content is conflicting, withdrawn or changed; manual review required');
 return 'already-synced';
}
function existing(root,r){
 return existingPremium(r,memberD1(root,`SELECT c.*,p.body_markdown,s.content_key AS managed_key,s.slug,s.title AS managed_title,s.kind AS managed_kind,s.contract_sha256,s.revision_sha256,s.body_sha256,s.reader_metadata_json,s.staging_test FROM member_content_catalog c LEFT JOIN member_premium_content p ON p.content_key=c.content_key LEFT JOIN member_premium_release_sync s ON s.content_key=c.content_key WHERE c.content_key=${q(r.content_key)} OR s.slug=${q(r.slug)} OR (c.access_level='public' AND c.public_path LIKE '%/'||${q(r.slug)}||'/')`));
}
function writePrivate(root,sql){
 const configPath='studio/wrangler.member.jsonc';
 memberConfig(parseLocalConfig(readFileSync(join(root,configPath),'utf8')));
 const temp=realpathSync(tmpdir()),rel=relative(realpathSync(root),temp);
 ensure(rel.startsWith('..'+sep)||isAbsolute(rel),'Temporary SQL directory must be outside the repository');
 const folder=mkdtempSync(join(temp,'rr-private-transfer-')),file=join(folder,'transfer.sql');
 try{
  writeFileSync(file,sql,{mode:0o600,flag:'wx'});
  // Never pass private body as a command-line argument or print Wrangler output.
  npmRun('npx',['wrangler@4.169.1','d1','execute','DB','--remote','--config',configPath,'--file',file,'--yes'],root);
 }finally{rmSync(folder,{recursive:true,force:true})}
}
async function main(){
 const args=process.argv.slice(2),root=git(process.cwd(),['rev-parse','--show-toplevel']);
 if(args.length===1&&args[0]==='--inventory'){
  const rows=memberD1(root,"SELECT (SELECT COUNT(*) FROM member_premium_release_sync) AS managed_premium,(SELECT COUNT(*) FROM member_premium_release_ingress) AS pending_ingress,(SELECT COUNT(*) FROM member_content_catalog WHERE access_level='premium' AND status='published') AS premium_catalogue");
  console.log(JSON.stringify(rows[0]));return;
 }
 if(args.length===2&&args[0]==='--withdraw-staging-test'&&args[1]==='--authorize-withdrawal'){
  const key='rr-'+fixtureDocument;
  const rows=memberD1(root,`UPDATE member_content_catalog SET status='withdrawn' WHERE content_key=${q(key)} AND access_level='premium' AND status='published' AND EXISTS(SELECT 1 FROM member_premium_release_sync WHERE content_key=${q(key)} AND staging_test=1 AND slug='premium-workflow-test') RETURNING content_key`);
  console.log(rows.length===1?'Private staging fixture withdrawn from member access.':'No published managed staging fixture to withdraw.');return;
 }
 const [id,mode,authorization,...extra]=args;
 ensure(uuid(id)&&!extra.length&&(['--check','--check-staging-test'].includes(mode)&&!authorization||mode==='--apply'&&authorization==='--authorize-private-release'||mode==='--apply-staging-test'&&authorization==='--authorize-private-staging-test'),'Usage: node scripts/private-premium-release.mjs <release-id> --check | --apply --authorize-private-release | --check-staging-test | --apply-staging-test --authorize-private-staging-test OR --inventory');
 const stagingTest=mode.endsWith('-staging-test'),verify=()=>validatePremium(liveRow(root,id),{stagingTest});
 const record=await verify(),sql=premiumInsertSQL(record),state=existing(root,record);
 const current=await verify();
 ensure(JSON.stringify(record)===JSON.stringify(current),'Staff approval changed during verification');
 if(mode.startsWith('--apply')&&state==='new'){
  writePrivate(root,sql);
  ensure(existing(root,record)==='already-synced','Private release readback failed');
  console.log('Exact premium release inserted into member staging only.');
 }else console.log(state==='already-synced'?'Exact private release already synced; no changes.':'Private premium release verified; eligible for staging insertion. No changes.');
 console.log('No public repository, deployment, entitlement or billing changes.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{const safe=['Fresh explicit premium-publication approval required; restricted and public reviews are not accepted','Only private premium release contracts are eligible','Reserved test content requires the dedicated private staging-test mode','Release approval is stale or invalid','Premium copy exceeds the initial private transfer size limit'];console.error('Private premium release failed:',safe.includes(e.message)?e.message:'Verification or transfer failed. Inspect current approval, staging database/configuration and existing catalogue before retrying.');process.exitCode=1});
