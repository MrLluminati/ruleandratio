// Read-only staff projection of verified inline production observations.
// Do not change the editorial workflow state or infer continuous availability.
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const oid=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const origin='https://ruleandratio.in';
const validPath=p=>typeof p==='string'&&/^\/(?:education|research|procedures|institutions|judgments|news|bare-acts)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(p);
const seconds=v=>typeof v==='string'?Math.floor(Date.parse(v)/1000):NaN;
const time=v=>Number.isSafeInteger(v)&&v>0&&v<=253402300799;
export async function projectPublication(row,now){
 if(!row)return {status:'unverified'};
 try{
  const r=JSON.parse(row.receipt_json),c=JSON.parse(row.contract_json),path=row.public_path;
  const observed=seconds(r.observedAt),deployed=seconds(r.deployment?.endedOn);
  if(!digest(row.receipt_sha256)||await sha(row.receipt_json)!==row.receipt_sha256||!digest(row.contract_sha256)||await sha(row.contract_json)!==row.contract_sha256||
   r.schema!=='rr.inline-media-deployment-receipt.v2'||r.state!=='observed-deployed'||c.schema!=='rr.inline-media-preparation.v1'||c.state!=='private-preparation-only'||c.target!=='public'||row.target!=='public'||
   r.releaseId!==row.release_id||c.releaseId!==row.release_id||c.documentId!==row.document_id||r.preparationSha256!==row.contract_sha256||c.revisionSha256!==row.release_revision||r.revisionSha256!==row.release_revision||c.reviewId!==row.release_review||r.reviewId!==row.release_review||c.generation!==row.release_generation||
   c.slug!==row.slug||c.contentKey!==row.content_key||c.publicPath!==path||r.publicPath!==path||!validPath(path)||!path.endsWith('/'+row.slug+'/')||
   !digest(r.packageSha256)||!digest(r.proofSha256)||!digest(r.htmlSha256)||!oid(r.mergeCommit)||r.mergeCommit!==row.merge_commit||!oid(r.deploymentCommit)||r.deploymentCommit!==row.deployment_commit||
   r.project!=='ruleandratio'||r.deployment?.id!==row.deployment_id||!time(observed)||observed!==row.observed_at||!time(row.recorded_at)||row.recorded_at<observed||row.recorded_at>now||
   !time(deployed)||deployed>observed||!Array.isArray(r.artifacts)||r.artifacts.length<2||!Array.isArray(r.images)||r.images.length!==r.artifacts.length-1)return {status:'unverified'};
  const current=row.doc_status==='approved'&&row.current_revision_hash===row.release_revision&&row.current_review_id===row.release_review&&row.doc_generation===row.release_generation&&row.review_decision==='approved'&&row.review_revision===row.release_revision&&row.current_plan===c.reviewPlanSha256&&row.review_plan===c.reviewPlanSha256&&typeof row.evidence_json==='string'&&await sha(row.evidence_json)===c.reviewEvidenceSha256&&JSON.parse(row.evidence_json).releaseScope==='public-release';
  return {status:current?'verified':'earlier',revision:row.current_revision_hash,generation:row.doc_generation,editorialStatus:row.doc_status,reviewId:row.current_review_id,url:origin+path,observedAt:observed,deployedAt:deployed,recordedAt:row.recorded_at,receiptHash:row.receipt_sha256,releaseId:row.release_id,releaseRevision:row.release_revision,releaseReview:row.release_review,releaseGeneration:row.release_generation,deploymentId:row.deployment_id,mergeCommit:row.merge_commit,deploymentCommit:row.deployment_commit};
 }catch{return {status:'unverified'}}
}
const fields=`c.document_id,c.id AS release_id,c.contract_json,c.contract_sha256,c.revision_hash AS release_revision,c.review_id AS release_review,c.generation AS release_generation,
 i.public_path,i.target,i.slug,i.content_key,d.status AS doc_status,d.current_revision_hash,d.current_review_id,d.generation AS doc_generation,d.review_plan_hash AS current_plan,
 v.decision AS review_decision,v.revision_hash AS review_revision,v.review_plan_hash AS review_plan,v.evidence_json,
 p.receipt_json,p.receipt_sha256,p.deployment_id,p.merge_commit,p.deployment_commit,p.observed_at,p.recorded_at`;
const joins=`FROM editorial_inline_deployment_receipts p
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
