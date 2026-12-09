import {lstatSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {git,ensure,staffD1,npmRun,parseLocalConfig,verifyOrigin,liveRow,bytes,sha} from './public-release-bridge.mjs';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {mediaPreparationIdentity,mediaPreparationContract} from '../studio/release-contract.mjs';
import {createDerivatives,PROFILE} from './media-derivatives.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const clean=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
export function parseMediaPreparation(raw){
 let m;try{m=JSON.parse(raw.toString('utf8'))}catch{throw Error('Invalid media manifest JSON')}
 ensure(m?.schema==='rr.media-preparation.v1'&&m.state==='private-preparation-only'&&m.target==='public'&&uuid.test(m.releaseId)&&uuid.test(m.image?.id)&&Number.isSafeInteger(m.image.version)&&m.image.version>=1&&m.profile===PROFILE,'Expected a private media preparation manifest');
 return m;
}
export async function validateMediaPreparation(raw,row,asset,{now=Math.floor(Date.now()/1000)}={}){
 const m=parseMediaPreparation(raw);
 ensure(row&&row.contract_json===raw.toString('utf8')&&row.contract_sha256===sha(raw),'Manifest does not match the private release record');
 ensure(row.release_id===m.releaseId&&row.document_id===m.documentId&&row.reserved_target==='public'&&row.status==='approved'&&row.current_review_id===m.reviewId&&row.current_revision_hash===m.revisionSha256&&row.generation===m.generation&&row.release_generation===m.generation&&row.release_revision===m.revisionSha256&&row.release_review===m.reviewId&&row.release_actor===m.requestedBy&&row.release_created===m.preparedAt,'Release approval is stale or invalid');
 ensure(row.reviewer_status==='active'&&['owner','admin','reviewer'].includes(row.reviewer_role)&&row.requester_status==='active'&&['owner','admin'].includes(row.requester_role),'Reviewer or requesting administrator is no longer authorised');
 const d={id:row.document_id,kind:row.kind,status:row.status,generation:row.generation,current_review_id:row.current_review_id,current_revision_hash:row.current_revision_hash,review_plan_hash:row.review_plan_hash};
 const r={id:row.review_id,document_id:row.review_document,decision:row.decision,revision_hash:row.review_revision,review_plan_hash:row.review_plan,created_at:row.review_created};
 const draft=await inspectDraft(d.kind,row.content),plan=JSON.parse(row.review_plan_json),ev=JSON.parse(row.evidence_json);
 ensure(Array.isArray(plan)&&plan.length&&sha(JSON.stringify(plan))===d.review_plan_hash&&clean(ev.reviewerName,200)&&clean(ev.summary,4000)&&Array.isArray(ev.checks)&&ev.checks.length===plan.length&&plan.every((label,i)=>ev.checks[i]?.label===label&&clean(ev.checks[i]?.note,4000))&&Array.isArray(ev.sources)&&ev.sources.length===draft.sources.length&&draft.sources.every(s=>ev.sources.some(e=>e.key===s.key&&clean(e.note,4000))),'Current review evidence is incomplete');
 ensure(Number.isSafeInteger(m.preparedAt)&&m.preparedAt<=now,'Invalid preparation timestamp');
 const identity=mediaPreparationIdentity(d,draft);
 ensure(identity.contentKey===row.reserved_key&&identity.slug===row.reserved_slug&&identity.publicPath===row.reserved_path,'Reserved identity mismatch');
 const rebuilt=mediaPreparationContract({releaseId:m.releaseId,identity,document:d,draft,review:r,evidence:ev,evidenceHash:sha(row.evidence_json),asset,actorId:row.release_actor,now:m.preparedAt});
 ensure(JSON.stringify(rebuilt)===JSON.stringify(m),'Media preparation binding differs');
 return {manifest:m,identity,asset,draft,review:r,evidence:ev,approvalSnapshot:{evidenceJson:row.evidence_json,reviewPlanJson:row.review_plan_json}};
}
function privateDir(root,name){
 const dir=join(root,name);
 if(!existsSync(dir))mkdirSync(dir,{mode:0o700});
 const st=lstatSync(dir);ensure(st.isDirectory()&&!st.isSymbolicLink(),'Private staging directory must be a real directory');
 return dir;
}
export async function verifyLiveMedia(root,raw){
 const m=parseMediaPreparation(raw);
 const cfg=parseLocalConfig(readFileSync(join(root,'studio/wrangler.staff.jsonc'),'utf8'));
 ensure(cfg.r2_buckets?.length===1&&cfg.r2_buckets[0].binding==='MEDIA'&&cfg.r2_buckets[0].bucket_name==='rr-media-staging','Expected private staging R2 binding');
 let rows,row;
 try{rows=staffD1(root,"SELECT a.id,a.sha256,a.mime,a.bytes,a.width,a.height,m.version,m.title,m.alt_text,m.caption,m.credit,m.rights_note FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id WHERE a.id='"+m.image.id+"' AND m.version="+m.image.version)}catch(e){throw Error('D1 image lookup failed: '+e.message)}
 ensure(rows.length===1,'Reviewed image version unavailable');
 try{row=liveRow(root,m.releaseId)}catch(e){throw Error('D1 release lookup failed: '+e.message)}
 return validateMediaPreparation(raw,row,rows[0]);
}
export async function regenerateLiveMedia(root,checked){
 const temp=mkdtempSync(join(tmpdir(),'rr-media-verify-'));
 try{
  const original=join(temp,'original.bin');
  try{npmRun('npx',['wrangler@4.169.1','r2','object','get','rr-media-staging/private/'+checked.manifest.image.id,'--remote','--file',original,'--config','studio/wrangler.staff.jsonc'],root)}catch(e){throw Error('Private R2 original retrieval failed: '+e.message)}
  const st=lstatSync(original);ensure(st.isFile()&&!st.isSymbolicLink()&&st.size===checked.asset.bytes,'Downloaded original size mismatch');
  return await createDerivatives(readFileSync(original),checked.asset);
 }finally{rmSync(temp,{recursive:true,force:true})}
}
async function main(){
 const [manifestPath,flag,...extra]=process.argv.slice(2);
 ensure(manifestPath&&flag==='--prepare-private'&&!extra.length,'Usage: npm run media:prepare-release -- <private manifest.json> --prepare-private');
 const root=git(process.cwd(),['rev-parse','--show-toplevel']);verifyOrigin(root);
 const raw=bytes(resolve(manifestPath)),m=parseMediaPreparation(raw);
 const verify=()=>verifyLiveMedia(root,raw);
 const checked=await verify();
 const staging=privateDir(root,'.rr-editorial'),media=privateDir(staging,'media-releases');
 git(root,['check-ignore','--','.rr-editorial/media-releases/probe.webp']);
 const temp=mkdtempSync(join(tmpdir(),'rr-media-release-'));let output;
 try{
  const original=join(temp,'original.bin');
  npmRun('npx',['wrangler@4.169.1','r2','object','get','rr-media-staging/private/'+m.image.id,'--remote','--file',original,'--config','studio/wrangler.staff.jsonc'],root);
  const stat=lstatSync(original);ensure(stat.isFile()&&!stat.isSymbolicLink()&&stat.size===checked.asset.bytes,'Downloaded original size mismatch');
  const {manifest,outputs}=await createDerivatives(readFileSync(original),checked.asset);
  await verify();
  output=mkdtempSync(join(media,m.releaseId+'-'));
  for(const item of outputs)writeFileSync(join(output,item.descriptor.file),item.data,{flag:'wx',mode:0o600});
  const receipt={schema:'rr.media-release-bundle.v1',state:'private-not-authorized-for-transfer',releaseId:m.releaseId,preparationSha256:sha(raw),revisionSha256:m.revisionSha256,reviewId:m.reviewId,metadataVersion:m.image.version,derivatives:manifest};
  writeFileSync(join(output,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  await verify();
  console.log('Review-bound private image bundle prepared:',output);
  console.log('No public transfer authorized; no R2 writes or Git changes performed.');
 }catch(e){if(output)rmSync(output,{recursive:true,force:true});throw e}
 finally{rmSync(temp,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Media release preparation failed:',e.message);process.exitCode=1});
