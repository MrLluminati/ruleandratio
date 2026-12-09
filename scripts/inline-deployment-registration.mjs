// Privileged local CLI only. Never accept an uploaded historical receipt as proof.
import {ensure,git,sha,parseLocalConfig} from './public-release-bridge.mjs';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {oid,publicMediaGuard} from './media-handoff-contract.mjs';

const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
// Use the official D1 query endpoint with bound parameters, not bulk import.
const account='dd1f027f6ec1fecff734b6f69b7b9579',database='39ba5a22-af4f-4556-861d-2fc0514794d7';
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+database+'/query';
export function registrationToken(){
 const token=process.env.RR_D1_WRITE_TOKEN;
 ensure(typeof token==='string'&&token.trim()===token&&token.length>=20&&!/\s/.test(token),'Configure RR_D1_WRITE_TOKEN locally for staff receipt recording');
 return token;
}
export function verifyRegistrationConfig(config){
 ensure(config.name==='rr-staff-staging'&&config.vars?.APP_MODE==='staff'&&config.vars?.APP_ORIGIN==='https://admin-staging.ruleandratio.in'&&config.d1_databases?.length===1&&config.d1_databases[0].binding==='DB'&&config.d1_databases[0].database_name==='rr-staff-staging'&&config.d1_databases[0].database_id===database,'Expected pinned staff staging D1 config');
 if(config.account_id!==undefined)ensure(config.account_id===account,'Unexpected Cloudflare account');
}
export function verifyRegistrationTree(tree,files){
 ensure(Array.isArray(files)&&files.length>=2&&files.length<=11&&files.every(f=>oid(f.blob))&&new Set(files.map(f=>f.destination)).size===files.length,'Invalid registration artifact inventory');
 const expected=files.map(f=>'100644 blob '+f.blob+'\t'+f.destination).sort();
 ensure(JSON.stringify(tree.split(/\r?\n/).filter(Boolean).sort())===JSON.stringify(expected),'Canonical deployment does not contain the exact reviewed release blobs');
}
export function checkRegistrationCommit(root,mergeCommit,deploymentCommit,files){
 ensure(oid(mergeCommit)&&oid(deploymentCommit),'Invalid registration commit identity');
 git(root,['merge-base','--is-ancestor',mergeCommit,deploymentCommit]);
 git(root,['merge-base','--is-ancestor',deploymentCommit,'origin/main']);
 verifyRegistrationTree(git(root,['ls-tree',deploymentCommit,'--',...files.map(f=>f.destination)]),files);
}
function mediaReceiptInsertSQL({manifest:m,raw,receipt,pkg,approvalSnapshot:a},featured){
 const table=featured?'editorial_featured_deployment_receipts':'editorial_inline_deployment_receipts';
 const receiptSchema=featured?'rr.media-deployment-receipt.v2':'rr.inline-media-deployment-receipt.v2';
 const manifestSchema=featured?'rr.media-preparation.v1':'rr.inline-media-preparation.v1';
 publicMediaGuard(m);
 ensure(Buffer.isBuffer(raw)&&receipt?.schema===receiptSchema&&receipt.state==='observed-deployed'&&m.schema===manifestSchema&&receipt.releaseId===m.releaseId&&receipt.preparationSha256===sha(raw)&&receipt.packageSha256===pkg.packageSha256&&digest(receipt.packageSha256)&&receipt.revisionSha256===m.revisionSha256&&receipt.reviewId===m.reviewId&&receipt.publicPath===m.publicPath&&oid(receipt.mergeCommit)&&oid(receipt.deploymentCommit)&&oid(receipt.prHead)&&Number.isSafeInteger(receipt.prNumber)&&receipt.prNumber>0&&typeof receipt.deployment?.id==='string'&&/^[a-f0-9-]{36}$/.test(receipt.deployment.id)&&digest(receipt.proofSha256)&&digest(receipt.htmlSha256),'Inline receipt does not bind the verified release');
 ensure(JSON.stringify(receipt.artifacts)===JSON.stringify(pkg.receipt.artifacts),'Receipt artifact inventory differs');
 ensure(a&&typeof a.evidenceJson==='string'&&sha(a.evidenceJson)===m.reviewEvidenceSha256&&typeof a.reviewPlanJson==='string'&&sha(JSON.stringify(JSON.parse(a.reviewPlanJson)))===m.reviewPlanSha256,'Approval snapshot differs');
 const observed=Math.floor(Date.parse(receipt.observedAt)/1000),json=JSON.stringify(receipt),hash=sha(json);
 ensure(Number.isSafeInteger(observed)&&observed>=m.preparedAt&&Number.isSafeInteger(m.generation)&&Number.isSafeInteger(m.reviewedAt)&&Number.isSafeInteger(m.preparedAt),'Invalid receipt or approval timestamps');
 // Single conditional INSERT: recheck approval, review evidence and identity at write time.
 // The private CLI's verified observation is not a signed receipt or a publication grant.
 const params=[];
 const q=value=>{const s=String(value);ensure(!s.includes('\0'),'Unexpected NUL in registration value');params.push(s);return '?'};
 const sql=`INSERT INTO ${table}(receipt_sha256,release_id,deployment_id,merge_commit,deployment_commit,observed_at,receipt_json)
 SELECT ${q(hash)},c.id,${q(receipt.deployment.id)},${q(receipt.mergeCommit)},${q(receipt.deploymentCommit)},${observed},${q(json)}
 FROM editorial_release_contracts c
 JOIN editorial_release_identities i ON i.document_id=c.document_id
 JOIN editorial_documents d ON d.id=c.document_id
 JOIN editorial_reviews r ON r.id=d.current_review_id AND r.document_id=d.id
 JOIN staff_accounts a ON a.id=r.reviewer_id
 JOIN staff_accounts b ON b.id=c.requested_by
 WHERE c.id=${q(m.releaseId)} AND c.document_id=${q(m.documentId)}
 AND c.contract_sha256=${q(receipt.preparationSha256)} AND c.contract_json=${q(raw.toString('utf8'))}
 AND c.generation=${m.generation} AND d.generation=c.generation
 AND c.revision_hash=${q(m.revisionSha256)} AND d.current_revision_hash=c.revision_hash
 AND c.review_id=${q(m.reviewId)} AND d.current_review_id=c.review_id
 AND c.requested_by=${q(m.requestedBy)} AND c.created_at=${m.preparedAt}
 AND d.status='approved' AND r.decision='approved' AND r.revision_hash=c.revision_hash
 AND r.created_at=${m.reviewedAt} AND d.review_plan_hash=${q(m.reviewPlanSha256)}
 AND r.review_plan_hash=d.review_plan_hash AND d.review_plan_json=${q(a.reviewPlanJson)}
 AND r.evidence_json=${q(a.evidenceJson)} AND json_extract(r.evidence_json,'$.releaseScope')='public-release'
 AND i.target='public' AND i.slug=${q(m.slug)} AND i.content_key=${q(m.contentKey)} AND i.public_path=${q(m.publicPath)}
 AND a.status='active' AND a.role IN ('owner','admin','reviewer')
 AND b.status='active' AND b.role IN ('owner','admin')${featured?`
 AND EXISTS(SELECT 1 FROM staff_media_assets ma JOIN staff_media_metadata mm ON mm.asset_id=ma.id WHERE ma.id=${q(m.image.id)} AND ma.sha256=${q(m.image.sha256)} AND ma.mime=${q(m.image.mime)} AND ma.bytes=CAST(${q(m.image.bytes)} AS INTEGER) AND ma.width=CAST(${q(m.image.width)} AS INTEGER) AND ma.height=CAST(${q(m.image.height)} AS INTEGER) AND mm.version=CAST(${q(m.image.version)} AS INTEGER) AND mm.title=${q(m.image.title)} AND mm.alt_text=${q(m.image.alt)} AND mm.caption=${q(m.image.caption)} AND mm.credit=${q(m.image.credit)} AND mm.rights_note=${q(m.image.rights)})`:''}
 RETURNING receipt_sha256;`;
 // D1 supports at most 100 bound parameters; bound data is never in argv.
 ensure(params.length<=100&&Buffer.byteLength(JSON.stringify({sql,params}),'utf8')<=1000000,'Registration request exceeds private size limit');
 return {hash,sql,params};
}
export function inlineReceiptInsertSQL(input){return mediaReceiptInsertSQL(input,false)}
export function featuredReceiptInsertSQL(input){
 const {manifest:m,pkg:p}=input;
 ensure(m?.image&&p?.receipt?.schema==='rr.media-release-package.v1'&&p.receipt.testOnly===false&&p.receipt.artifacts?.length===3,'Expected exact featured-only package');
 return mediaReceiptInsertSQL(input,true);
}
export async function submitInlineReceipt({hash,sql,params},token,fetchImpl=fetch){
 let response;
 try{response=await fetchImpl(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({sql,params})})}
 catch{throw Error('Staff D1 registration request failed; check ledger before retrying')}
 ensure(response.ok,'Staff D1 registration HTTP error ('+response.status+'); check ledger before retrying');
 let body;try{body=await response.json()}catch{throw Error('Staff D1 registration response invalid; check ledger before retrying')}
 const results=body?.result;
 ensure(body?.success===true&&Array.isArray(results)&&results.length===1&&results[0].success===true&&Array.isArray(results[0].results),'Staff D1 registration failed; check ledger before retrying');
 const rows=results[0].results;
 ensure(rows.length===1&&rows[0].receipt_sha256===hash,'Inline receipt registration rejected by current approval guard');
 return hash;
}
export async function recordVerifiedInlineReceipt(root,input,token){
 verifyRegistrationConfig(parseLocalConfig(readFileSync(join(root,'studio/wrangler.staff.jsonc'),'utf8')));
 return submitInlineReceipt(inlineReceiptInsertSQL(input),token);
}

export async function recordVerifiedFeaturedReceipt(root,input,token){
 verifyRegistrationConfig(parseLocalConfig(readFileSync(join(root,'studio/wrangler.staff.jsonc'),'utf8')));
 return submitInlineReceipt(featuredReceiptInsertSQL(input),token);
}
