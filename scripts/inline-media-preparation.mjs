import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ensure,sha,staffD1,liveRow,parseLocalConfig} from './public-release-bridge.mjs';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {inlinePreparationIdentity,inlinePreparationContract} from '../studio/release-contract.mjs';
import {PROFILE} from './media-derivatives.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const clean=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
function validRef(a){return a&&typeof a.id==='string'&&uuid.test(a.id)&&typeof a.sha256==='string'&&hash.test(a.sha256)&&Number.isSafeInteger(a.version)&&a.version>=1}
export function parseInlinePreparation(raw){
 ensure(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=256*1024,'Expected bounded private inline preparation manifest');
 let m;try{m=JSON.parse(raw.toString('utf8'))}catch{throw Error('Invalid inline manifest JSON')}
 ensure(m?.schema==='rr.inline-media-preparation.v1'&&m.state==='private-preparation-only'&&m.target==='public'&&typeof m.releaseId==='string'&&uuid.test(m.releaseId)&&m.profile===PROFILE&&Array.isArray(m.placements)&&m.placements.length>=1&&m.placements.length<=8&&m.placements.every((p,i)=>p?.occurrence===i+1&&validRef(p.image))&&(m.featured===null||validRef(m.featured)),'Expected a private inline preparation manifest');
 return m;
}
export function manifestRefs(m){
 const refs=[...m.placements.map(p=>p.image),...(m.featured?[m.featured]:[])];
 const unique=new Map();
 for(const ref of refs){const key=ref.id+':'+ref.version;ensure(!unique.has(key)||unique.get(key).sha256===ref.sha256,'Conflicting manifest registry binding');unique.set(key,ref)}
 return [...unique.values()];
}
export async function validateInlinePreparation(raw,row,assets,{now=Math.floor(Date.now()/1000)}={}){
 const m=parseInlinePreparation(raw);
 ensure(row&&row.contract_json===raw.toString('utf8')&&row.contract_sha256===sha(raw),'Manifest does not match the private release record');
 ensure(row.release_id===m.releaseId&&row.document_id===m.documentId&&row.reserved_target==='public'&&row.status==='approved'&&row.current_review_id===m.reviewId&&row.current_revision_hash===m.revisionSha256&&row.generation===m.generation&&row.release_generation===m.generation&&row.release_revision===m.revisionSha256&&row.release_review===m.reviewId&&row.release_actor===m.requestedBy&&row.release_created===m.preparedAt,'Release approval is stale or invalid');
 ensure(row.reviewer_status==='active'&&['owner','admin','reviewer'].includes(row.reviewer_role)&&row.requester_status==='active'&&['owner','admin'].includes(row.requester_role),'Reviewer or requesting administrator is no longer authorised');
 const d={id:row.document_id,kind:row.kind,status:row.status,generation:row.generation,current_review_id:row.current_review_id,current_revision_hash:row.current_revision_hash,review_plan_hash:row.review_plan_hash};
 const r={id:row.review_id,document_id:row.review_document,decision:row.decision,revision_hash:row.review_revision,review_plan_hash:row.review_plan,created_at:row.review_created};
 const draft=await inspectDraft(d.kind,row.content),plan=JSON.parse(row.review_plan_json),ev=JSON.parse(row.evidence_json);
 ensure(Array.isArray(plan)&&plan.length&&sha(JSON.stringify(plan))===d.review_plan_hash&&clean(ev.reviewerName,200)&&clean(ev.summary,4000)&&Array.isArray(ev.checks)&&ev.checks.length===plan.length&&plan.every((label,i)=>ev.checks[i]?.label===label&&clean(ev.checks[i]?.note,4000))&&Array.isArray(ev.sources)&&ev.sources.length===draft.sources.length&&draft.sources.every(s=>ev.sources.some(e=>e.key===s.key&&clean(e.note,4000))),'Current review evidence is incomplete');
 ensure(Number.isSafeInteger(m.preparedAt)&&m.preparedAt<=now,'Invalid preparation timestamp');
 const identity=inlinePreparationIdentity(d,draft);
 ensure(identity.contentKey===row.reserved_key&&identity.slug===row.reserved_slug&&identity.publicPath===row.reserved_path,'Reserved identity mismatch');
 const rebuilt=inlinePreparationContract({releaseId:m.releaseId,identity,document:d,draft,review:r,evidence:ev,evidenceHash:sha(row.evidence_json),assets,actorId:row.release_actor,now:m.preparedAt});
 ensure(JSON.stringify(rebuilt)===JSON.stringify(m),'Inline preparation binding differs');
 return {manifest:m,identity,assets,draft,review:r,evidence:ev,approvalSnapshot:{evidenceJson:row.evidence_json,reviewPlanJson:row.review_plan_json}};
}
export async function verifyLiveInlineMedia(root,raw){
 const m=parseInlinePreparation(raw),cfg=parseLocalConfig(readFileSync(join(root,'studio/wrangler.staff.jsonc'),'utf8'));
 ensure(cfg.r2_buckets?.length===1&&cfg.r2_buckets[0].binding==='MEDIA'&&cfg.r2_buckets[0].bucket_name==='rr-media-staging','Expected private staging R2 binding');
 const row=liveRow(root,m.releaseId),assets=[];
 for(const ref of manifestRefs(m)){
  const rows=staffD1(root,"SELECT a.id,a.sha256,a.mime,a.bytes,a.width,a.height,m.version,m.title,m.alt_text,m.caption,m.credit,m.rights_note FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id WHERE a.id='"+ref.id+"' AND m.version="+ref.version);
  ensure(rows.length===1,'Reviewed image version unavailable');assets.push(rows[0]);
 }
 return validateInlinePreparation(raw,row,assets);
}
