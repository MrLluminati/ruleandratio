// Read-only staff projection of verified standard, featured and inline production observations.
// Do not change the editorial workflow state or infer continuous availability.
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const oid=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const origin='https://ruleandratio.in';
const validPath=p=>typeof p==='string'&&/^\/(?:education|research|procedures|institutions|judgments|news|bare-acts(?:\/acts)?)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(p);
const seconds=v=>typeof v==='string'?Math.floor(Date.parse(v)/1000):NaN;
const time=v=>Number.isSafeInteger(v)&&v>0&&v<=253402300799;
const modes=Object.freeze({
 standard:{receipt:'rr.public-deployment-receipt.v1',contract:'rr.release.v1',state:'prepared-not-published'},
 featured:{receipt:'rr.media-deployment-receipt.v2',contract:'rr.media-preparation.v1',state:'private-preparation-only'},
 inline:{receipt:'rr.inline-media-deployment-receipt.v2',contract:'rr.inline-media-preparation.v1',state:'private-preparation-only'}
});
export async function projectPublication(row,now){
 if(!row)return {status:'unverified'};
 try{
  const r=JSON.parse(row.receipt_json),c=JSON.parse(row.contract_json),path=row.public_path;
  const observed=seconds(r.observedAt),deployed=seconds(r.deployment?.endedOn),source=row.release_source,mode=Object.hasOwn(modes,source)?modes[source]:null;
  if(!mode)return {status:'unverified'};
  const deploymentCommit=source==='standard'?r.mergeCommit:r.deploymentCommit;
  const binding=source==='standard'
   ?r.contractSha256===row.contract_sha256&&digest(c.artifactSha256)&&r.artifactSha256===c.artifactSha256
   :r.preparationSha256===row.contract_sha256&&r.revisionSha256===row.release_revision&&r.reviewId===row.release_review&&digest(r.packageSha256)&&Array.isArray(r.artifacts)&&Array.isArray(r.images)&&(source==='featured'?r.artifacts.length===3&&r.images.length===2:r.artifacts.length>=2&&r.images.length===r.artifacts.length-1);
  if(!digest(row.receipt_sha256)||await sha(row.receipt_json)!==row.receipt_sha256||!digest(row.contract_sha256)||await sha(row.contract_json)!==row.contract_sha256||
   r.schema!==mode.receipt||r.state!=='observed-deployed'||c.schema!==mode.contract||c.state!==mode.state||c.target!=='public'||row.target!=='public'||!binding||
   r.releaseId!==row.release_id||c.releaseId!==row.release_id||c.documentId!==row.document_id||c.revisionSha256!==row.release_revision||c.reviewId!==row.release_review||c.generation!==row.release_generation||
   c.slug!==row.slug||c.contentKey!==row.content_key||c.publicPath!==path||r.publicPath!==path||!validPath(path)||!path.endsWith('/'+row.slug+'/')||
   !digest(r.proofSha256)||!digest(r.htmlSha256)||!oid(r.mergeCommit)||r.mergeCommit!==row.merge_commit||!oid(deploymentCommit)||deploymentCommit!==row.deployment_commit||
   r.project!=='ruleandratio'||r.deployment?.id!==row.deployment_id||!time(observed)||observed!==row.observed_at||!time(row.recorded_at)||row.recorded_at<observed||row.recorded_at>now||
   !time(deployed)||deployed>observed)return {status:'unverified'};
  const current=row.doc_status==='approved'&&row.current_revision_hash===row.release_revision&&row.current_review_id===row.release_review&&row.doc_generation===row.release_generation&&row.review_decision==='approved'&&row.review_revision===row.release_revision&&row.current_plan===c.reviewPlanSha256&&row.review_plan===c.reviewPlanSha256&&typeof row.evidence_json==='string'&&await sha(row.evidence_json)===c.reviewEvidenceSha256&&JSON.parse(row.evidence_json).releaseScope==='public-release';
  return {status:current?'verified':'earlier',source,revision:row.current_revision_hash,generation:row.doc_generation,editorialStatus:row.doc_status,reviewId:row.current_review_id,url:origin+path,observedAt:observed,deployedAt:deployed,recordedAt:row.recorded_at,receiptHash:row.receipt_sha256,releaseId:row.release_id,releaseRevision:row.release_revision,releaseReview:row.release_review,releaseGeneration:row.release_generation,deploymentId:row.deployment_id,mergeCommit:row.merge_commit,deploymentCommit:row.deployment_commit};
 }catch{return {status:'unverified'}}
}
const fields=`c.document_id,c.id AS release_id,c.contract_json,c.contract_sha256,c.revision_hash AS release_revision,c.review_id AS release_review,c.generation AS release_generation,
 i.public_path,i.target,i.slug,i.content_key,d.status AS doc_status,d.current_revision_hash,d.current_review_id,d.generation AS doc_generation,d.review_plan_hash AS current_plan,
 v.decision AS review_decision,v.revision_hash AS review_revision,v.review_plan_hash AS review_plan,v.evidence_json,
 p.release_source,p.receipt_json,p.receipt_sha256,p.deployment_id,p.merge_commit,p.deployment_commit,p.observed_at,p.recorded_at`;
// All ledgers expose the same read-only projection. Standard receipts bind the
// exact merge commit; the other ledgers record the verified descendant commit.
const joins=`FROM (
 SELECT 'standard' AS release_source,release_id,receipt_json,receipt_sha256,deployment_id,merge_commit,merge_commit AS deployment_commit,observed_at,recorded_at FROM editorial_public_deployment_receipts
 UNION ALL
 SELECT 'featured',release_id,receipt_json,receipt_sha256,deployment_id,merge_commit,deployment_commit,observed_at,recorded_at FROM editorial_featured_deployment_receipts
 UNION ALL
 SELECT 'inline',release_id,receipt_json,receipt_sha256,deployment_id,merge_commit,deployment_commit,observed_at,recorded_at FROM editorial_inline_deployment_receipts
 ) p
 JOIN editorial_release_contracts c ON c.id=p.release_id
 JOIN editorial_documents d ON d.id=c.document_id
 JOIN editorial_release_identities i ON i.document_id=c.document_id
 LEFT JOIN editorial_reviews v ON v.id=d.current_review_id AND v.document_id=d.id`;
const staffScope=`AND EXISTS(SELECT 1 FROM staff_accounts a WHERE a.id=? AND a.role=? AND a.status='active')
 AND (? IN ('owner','admin') OR EXISTS(SELECT 1 FROM editorial_assignments x WHERE x.document_id=d.id AND x.staff_id=?))`;
// One bounded query for the current page. The SQL repeats the server-loaded
// staff identity/assignment check; no receipt JSON is exposed to the browser.
export async function publicationStates(db,actor,ids,now){
 const result=new Map();
 if(!ids.length)return result;
 if(ids.length>30||!ids.every(id=>typeof id==='string'))throw Error('Invalid publication projection batch');
 const marks=ids.map(()=>'?').join(',');
 const sql=`WITH ranked AS (SELECT ${fields},ROW_NUMBER() OVER(PARTITION BY c.document_id ORDER BY p.observed_at DESC,p.recorded_at DESC,p.receipt_sha256 DESC) AS position ${joins} WHERE c.document_id IN (${marks}) ${staffScope}) SELECT * FROM ranked WHERE position=1`;
 const rows=(await db.prepare(sql).bind(...ids,actor.id,actor.role,actor.role,actor.id).all()).results;
 for(const row of rows)result.set(row.document_id,await projectPublication(row,now));
 return result;
}

// History uses the same integrity checks and assignment scope as the current badge.
// Numbered pages avoid exposing private receipt hashes in navigation URLs.
export const historyPageSize=10;
export function parseHistoryPage(value){
 if(value===null)return 1;
 if(!/^[1-9][0-9]{0,3}$/.test(value))throw Object.assign(Error('Invalid deployment history page'),{status:400});
 return Number(value);
}
export async function publicationHistory(db,actor,id,now,page=1){
 if(!Number.isSafeInteger(page)||page<1||page>9999)throw Error('Invalid deployment history page');
 const sql=`SELECT ${fields} ${joins} WHERE c.document_id=? ${staffScope} ORDER BY p.observed_at DESC,p.recorded_at DESC,p.receipt_sha256 DESC LIMIT ? OFFSET ?`;
 const rows=(await db.prepare(sql).bind(id,actor.id,actor.role,actor.role,actor.id,historyPageSize+1,(page-1)*historyPageSize).all()).results;
 const items=[];
 for(const row of rows.slice(0,historyPageSize))items.push(await projectPublication(row,now));
 return {items,page,hasOlder:page<9999&&rows.length>historyPageSize};
}

// Exact delivery classification is computed by the same hash-validated projection
// used by individual documents. Bound the staging scan, rather than reporting
// an approximate count or filtering only the already-paginated rows.
export const deliveryScanLimit=120;
export async function classifyCollection(db,actor,rows,now){
 if(rows.length>deliveryScanLimit)return null;
 const states=new Map();
 for(let i=0;i<rows.length;i+=30){
  const batch=rows.slice(i,i+30),found=await publicationStates(db,actor,batch.map(r=>r.id),now);
  for(const row of batch){
   const p=found.get(row.id);
   const consistent=p&&p.revision===row.current_revision_hash&&p.generation===row.generation&&p.editorialStatus===row.status&&p.reviewId===row.current_review_id;
   states.set(row.id,consistent?p:{status:'unverified'});
  }
 }
 return states;
}
// A saved preparation is not an authorization to transfer. Only return the
// exact current public contract, with integrity and current staff binding.
export async function currentPublicPreparation(db,actor,doc,now,source){
 const mode=Object.hasOwn(modes,source)?modes[source]:null;
 if(!mode)return null;
 if(!['owner','admin'].includes(actor.role)||doc.status!=='approved'||!doc.current_review_id)return null;
 const row=await db.prepare(`SELECT c.id,c.contract_json,c.contract_sha256,c.created_at,i.slug,i.target,i.public_path,i.content_key,r.evidence_json,r.review_plan_hash,r.created_at AS reviewed_at
 FROM editorial_release_contracts c JOIN editorial_release_identities i ON i.document_id=c.document_id
 JOIN editorial_documents d ON d.id=c.document_id
 JOIN editorial_reviews r ON r.id=d.current_review_id AND r.document_id=d.id
 JOIN staff_accounts reviewer ON reviewer.id=r.reviewer_id
 JOIN staff_accounts requester ON requester.id=c.requested_by
 WHERE d.id=? AND d.status='approved' AND d.current_revision_hash=? AND d.current_review_id=? AND d.generation=? AND d.review_plan_hash=?
 AND c.revision_hash=d.current_revision_hash AND c.review_id=d.current_review_id AND c.generation=d.generation
 AND r.decision='approved' AND r.revision_hash=d.current_revision_hash AND r.review_plan_hash=d.review_plan_hash
 AND reviewer.status='active' AND reviewer.role IN ('owner','admin','reviewer') AND requester.status='active' AND requester.role IN ('owner','admin')
 AND i.target='public' AND json_extract(c.contract_json,'$.schema')=?
 AND EXISTS(SELECT 1 FROM staff_accounts a WHERE a.id=? AND a.role=? AND a.status='active')
 ORDER BY c.created_at DESC,c.id DESC LIMIT 1`).bind(doc.id,doc.current_revision_hash,doc.current_review_id,doc.generation,doc.review_plan_hash,mode.contract,actor.id,actor.role).first();
 if(!row)return null;
 try{
  const c=JSON.parse(row.contract_json);
  if(!digest(row.contract_sha256)||await sha(row.contract_json)!==row.contract_sha256||c.releaseId!==row.id||c.documentId!==doc.id||c.schema!==mode.contract||c.state!==mode.state||c.target!=='public'||c.slug!==row.slug||c.contentKey!==row.content_key||c.publicPath!==row.public_path||!validPath(c.publicPath)||c.revisionSha256!==doc.current_revision_hash||c.reviewId!==doc.current_review_id||c.generation!==doc.generation||c.reviewPlanSha256!==doc.review_plan_hash||c.reviewedAt!==row.reviewed_at||c.preparedAt!==row.created_at||c.preparedAt>now||await sha(row.evidence_json)!==c.reviewEvidenceSha256||JSON.parse(row.evidence_json).releaseScope!=='public-release')return null;
  if(source==='standard'&&!digest(c.artifactSha256))return null;
  return {id:row.id,preparedAt:row.created_at,source};
 }catch{return null}
}

export function currentInlinePreparation(db,actor,doc,now){return currentPublicPreparation(db,actor,doc,now,'inline')}
