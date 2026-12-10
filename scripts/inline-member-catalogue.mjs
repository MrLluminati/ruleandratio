// Privileged operator-side verification. No staff writes or public transfer.
import {ensure,sha,staffD1} from './public-release-bridge.mjs';
import {parseInlinePreparation,verifyLiveInlineMedia} from './inline-media-preparation.mjs';
import {regenerateInlinePackage} from './inline-media-package.mjs';
import {inlineReleaseFiles} from './inline-media-handoff-contract.mjs';
import {checkRegistrationCommit} from './inline-deployment-registration.mjs';
import {fetchImage} from './inline-media-release-handoff.mjs';
import {parsePublicArticle} from './verify-public-media.mjs';
import {verifyLive} from './public-release-provenance.mjs';
import {publicMediaGuard,oid} from './media-handoff-contract.mjs';

const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const seconds=s=>typeof s==='string'?Math.floor(Date.parse(s)/1000):NaN;
const q=value=>"CAST(X'"+Buffer.from(String(value),'utf8').toString('hex')+"' AS TEXT)";
const origin='https://ruleandratio.in';

function mediaReceiptBinding(m,raw,row,p,{now=Math.floor(Date.now()/1000)}={},featured=false){
 const receiptSchema=featured?'rr.media-deployment-receipt.v2':'rr.inline-media-deployment-receipt.v2';
 const manifestSchema=featured?'rr.media-preparation.v1':'rr.inline-media-preparation.v1';
 publicMediaGuard(m);
 ensure(row&&typeof row.receipt_json==='string'&&Buffer.byteLength(row.receipt_json)<=256*1024&&digest(row.receipt_sha256)&&sha(row.receipt_json)===row.receipt_sha256,'Inline staff receipt digest mismatch');
 let r;try{r=JSON.parse(row.receipt_json)}catch{throw Error('Invalid inline staff receipt JSON')}
 ensure(r?.schema===receiptSchema&&r.state==='observed-deployed'&&m.schema===manifestSchema&&m.state==='private-preparation-only'&&r.releaseId===m.releaseId&&row.release_id===m.releaseId&&r.preparationSha256===sha(raw)&&r.revisionSha256===m.revisionSha256&&r.reviewId===m.reviewId&&r.publicPath===m.publicPath&&r.project==='ruleandratio','Inline receipt does not bind exact current public approval');
 ensure(p.receipt.preparationSha256===sha(raw)&&digest(r.packageSha256)&&r.packageSha256===p.packageSha256&&JSON.stringify(r.artifacts)===JSON.stringify(p.receipt.artifacts),'Inline receipt package or artifact inventory differs from regenerated approved package');
 ensure(oid(r.mergeCommit)&&r.mergeCommit===row.merge_commit&&oid(r.deploymentCommit)&&r.deploymentCommit===row.deployment_commit&&oid(r.prHead)&&positive(r.prNumber)&&positive(r.ci?.run)&&positive(r.ci?.attempt)&&positive(r.ci?.cloudflareCheck)&&uuid(r.deployment?.id)&&r.deployment.id===row.deployment_id&&typeof r.deployment.url==='string'&&/^https:\/\/[a-f0-9]{8,64}\.ruleandratio\.pages\.dev$/.test(r.deployment.url)&&digest(r.htmlSha256)&&digest(r.proofSha256),'Invalid registered inline deployment evidence');
 const observed=seconds(r.observedAt),deployed=seconds(r.deployment.endedOn);
 ensure(positive(observed)&&observed===row.observed_at&&observed>=m.preparedAt&&positive(deployed)&&deployed<=observed&&positive(row.recorded_at)&&row.recorded_at>=observed&&row.recorded_at<=now,'Invalid inline receipt timestamps');
 const media=p.receipt.artifacts.slice(1);
 ensure(Array.isArray(r.images)&&r.images.length===media.length&&media.every((a,i)=>{
  const image=r.images[i];
  return image?.path==='/'+a.destination.slice(7)&&['immutable','canonical'].every(k=>image[k]?.sha256===a.sha256&&image[k]?.bytes===a.bytes&&typeof image[k]?.cacheControl==='string'&&image[k].cacheControl.length>0);
 }),'Registered inline image evidence differs from approved package');
 return r;
}

export function inlineReceiptBinding(m,raw,row,p,options){return mediaReceiptBinding(m,raw,row,p,options,false)}
export function featuredReceiptBinding(m,raw,row,p,options){return mediaReceiptBinding(m,raw,row,p,options,true)}

export function inlineCatalogueRelease(m,raw,row,p){
 // This validates the article route, unique content-addressed media paths,
 // all artifact bytes, and the exact deterministic private package.
 const files=inlineReleaseFiles(p,m);
 const receipt=inlineReceiptBinding(m,raw,row,p);
 const candidate=p.files[0].data,data=parsePublicArticle(candidate.toString('utf8'));
 return {m:{...m,title:data.title,kind:'article',artifactSha256:files[0].sha256},checked:{identity:{destination:m.destination}},candidate,receipt,receiptHash:row.receipt_sha256,manifestHash:sha(raw),files,package:p,source:'inline'};
}

export async function loadInlineCatalogueRelease(root,raw,prior){
 const m=parseInlinePreparation(raw);
 // Select the newest ledger observation, never a supplied local receipt and
 // never fall back to an older observation when current evidence is invalid.
 const receipts=staffD1(root,`SELECT receipt_sha256,release_id,deployment_id,merge_commit,deployment_commit,observed_at,recorded_at,receipt_json FROM editorial_inline_deployment_receipts WHERE release_id=${q(m.releaseId)} ORDER BY observed_at DESC,recorded_at DESC,receipt_sha256 DESC LIMIT 1`);
 ensure(receipts.length===1,'No registered inline staff deployment receipt for this release');
 let p;
 if(prior){
  ensure(prior.source==='inline'&&prior.manifestHash===sha(raw),'Inline preparation changed during sync');
  await verifyLiveInlineMedia(root,raw);
  p=prior.package;
 }else p=await regenerateInlinePackage(root,raw);
 return inlineCatalogueRelease(m,raw,receipts[0],p);
}

export function verifyInlineCatalogueTrees(root,release,commit){
 const {receipt,files}=release;
 // All three trees must contain exactly the approved regular file blobs.
 // The recorded deployment and current production must descend from the merge.
 checkRegistrationCommit(root,receipt.mergeCommit,receipt.mergeCommit,files);
 checkRegistrationCommit(root,receipt.mergeCommit,receipt.deploymentCommit,files);
 checkRegistrationCommit(root,receipt.deploymentCommit,commit,files);
}
export async function verifyInlineCatalogueLive(release,deployment,commit,{page=verifyLive,image=fetchImage}={}){
 const live=await page(deployment,commit,release.m.publicPath,release.m.artifactSha256);
 for(const f of release.files.slice(1)){
  await image(deployment.url,f);
  await image(origin,f);
 }
 return live;
}
