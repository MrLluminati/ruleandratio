import {blockInlineRelease,parseInlineDraft,validateInlineBinding} from './inline-draft.mjs';
import {stringify} from 'yaml';
// Pure construction: caller must load and validate current approval and reserve identity atomically.
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const id=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,79}$/.test(s);
const sections={news:'news',judgment:'judgments',legislation:'bare-acts',procedure:'procedures',research:'research',education:'education',institution:'institutions'};
function invalid(message){throw Object.assign(Error(message),{status:422})}
export function releaseIdentity(document,draft,target){
 blockInlineRelease(draft);
 if(draft.data.featuredMedia!==undefined)invalid('Featured image delivery is not enabled; release preparation is blocked until a supported media handoff exists');
 return identityCore(document,draft,target);
}
function identityCore(document,draft,target){
 const slug=draft.data.slug;
 if(!id(document.id)||typeof slug!=='string'||slug.length>80||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))invalid('Invalid release identity or slug');
 if(!['public','premium'].includes(target))invalid('Explicit release target required');
 if(target==='premium'&&document.kind==='statute')invalid('Premium statutory JSON is not supported by the private research reader');
 const section=document.kind==='statute'?'bare-acts':Object.hasOwn(sections,draft.data.type)?sections[draft.data.type]:null;
 if(!section)invalid('Unsupported publication type');
 if(section==='news'&&slug==='digests')invalid('Reserved news archive slug');
 const publicPath=target==='public'?(document.kind==='statute'?'/bare-acts/acts/'+slug+'/':'/'+section+'/'+slug+'/'):null;
 const destination=target==='public'?(document.kind==='statute'?'src/content/statutes/'+slug+'.json':'src/content/articles/'+slug+'.md'):null;
 const kind=document.kind==='statute'?'statute':document.kind==='judgment'?'judgment':document.kind==='news'?'news':draft.data.type==='research'?'research':'article';
 return {contentKey:'rr-'+document.id,slug,target,publicPath,destination,kind};
}
function validateBinding({releaseId,document,draft,review,evidenceHash,actorId,now}){
 if(!id(releaseId)||!id(document.id)||!id(review.id)||!id(actorId)||!sha(draft.hash)||!sha(document.review_plan_hash)||!sha(evidenceHash)||document.status!=='approved'||document.current_review_id!==review.id||document.current_revision_hash!==draft.hash||review.document_id!==document.id||review.revision_hash!==draft.hash||review.review_plan_hash!==document.review_plan_hash||review.decision!=='approved'||!Number.isSafeInteger(document.generation)||document.generation<0||!Number.isSafeInteger(now)||!Number.isSafeInteger(review.created_at)||review.created_at>now)invalid('Release approval binding is invalid');
 if(!draft.sources.some(s=>s.kind==='primary')||draft.sources.some(s=>!sha(s.key)||s.kind==='primary'&&!s.pinpoint))invalid('Primary sources and pinpoints required');
}
export function releaseContract({releaseId,identity,document,draft,review,evidenceHash,candidateHash,actorId,now}){
 validateBinding({releaseId,document,draft,review,evidenceHash,actorId,now});
 const expected=releaseIdentity(document,draft,identity.target);
 if(JSON.stringify(identity)!==JSON.stringify(expected))invalid('Release identity mismatch');
 if(identity.target==='public'?!sha(candidateHash):candidateHash!==null)invalid('Invalid artifact hash for release target');
 return {schema:'rr.release.v1',releaseId,state:'prepared-not-published',documentId:document.id,contentKey:identity.contentKey,slug:identity.slug,title:draft.data.title,kind:identity.kind,target:identity.target,publicPath:identity.publicPath,destination:identity.destination,revisionSha256:draft.hash,reviewId:review.id,reviewPlanSha256:document.review_plan_hash,reviewEvidenceSha256:evidenceHash,sourceKeys:draft.sources.map(s=>s.key),generation:document.generation,requestedBy:actorId,reviewedAt:review.created_at,preparedAt:now,artifactSha256:candidateHash};
}

// Reconstruct the exact public artifact from reviewed bytes and the original preparation time.
export function publicCandidate(document,draft,review,evidence,preparedAt){
 blockInlineRelease(draft);
 if(draft.data.featuredMedia!==undefined)invalid('Private featured media cannot be exported');
 const day=seconds=>new Date(seconds*1000).toISOString().slice(0,10);
 const data={...draft.data,draft:false,reviewer:evidence.reviewerName,reviewedAt:day(review.created_at)};
 if(document.kind!=='statute')data.publishedAt=day(preparedAt);
 if(document.kind==='news')data.news={...data.news,verification:'verified'};
 return document.kind==='statute'?JSON.stringify(data,null,2)+'\n':'---\n'+stringify(data)+'---\n'+draft.body;
}

// Distinct private planning schema. The v1 article bridge intentionally rejects this record.
export function mediaPreparationIdentity(document,draft){
 blockInlineRelease(draft);
 if(document.kind!=='article'||!draft.data.featuredMedia)invalid('Featured article revision required');
 return identityCore(document,draft,'public');
}
const clean=(s,max,optional=false)=>typeof s==='string'&&s.length<=max&&(optional||s.trim().length>0)&&!/[\u0000-\u001f\u007f]/u.test(s);
export function mediaPreparationContract({releaseId,identity,document,draft,review,evidence,evidenceHash,asset,actorId,now}){
 validateBinding({releaseId,document,draft,review,evidenceHash,actorId,now});
 const expected=mediaPreparationIdentity(document,draft);
 if(JSON.stringify(identity)!==JSON.stringify(expected))invalid('Release identity mismatch');
 const ref=draft.data.featuredMedia,proof=evidence?.featuredMedia,version=ref.version??1;
 if(evidence?.releaseScope!=='public-release'||!proof||proof.id!==ref.id||proof.sha256!==ref.sha256||(proof.version??1)!==version||typeof proof.note!=='string'||!proof.note.trim()||proof.note.length>4000)invalid('Current explicit public review and exact featured image evidence required');
 if(!asset||asset.id!==ref.id||asset.sha256!==ref.sha256||asset.version!==version||!['image/png','image/jpeg','image/webp'].includes(asset.mime)||!Number.isSafeInteger(asset.bytes)||asset.bytes<24||asset.bytes>5*1024*1024||!Number.isSafeInteger(asset.width)||!Number.isSafeInteger(asset.height)||asset.width<1||asset.height<1||asset.width>6000||asset.height>6000||asset.width*asset.height>24000000||!clean(asset.title,160)||!clean(asset.alt_text,500)||!clean(asset.caption,500,true)||!clean(asset.credit,300)||!clean(asset.rights_note,1000))invalid('Exact registered image metadata required');
 return {schema:'rr.media-preparation.v1',state:'private-preparation-only',releaseId,documentId:document.id,contentKey:identity.contentKey,slug:identity.slug,target:'public',publicPath:identity.publicPath,destination:identity.destination,revisionSha256:draft.hash,reviewId:review.id,reviewPlanSha256:document.review_plan_hash,reviewEvidenceSha256:evidenceHash,generation:document.generation,requestedBy:actorId,reviewedAt:review.created_at,preparedAt:now,sourceKeys:draft.sources.map(s=>s.key),image:{id:asset.id,sha256:asset.sha256,version,mime:asset.mime,bytes:asset.bytes,width:asset.width,height:asset.height,title:asset.title,alt:asset.alt_text,caption:asset.caption,credit:asset.credit,rights:asset.rights_note},profile:'rr.webp.v1'};
}

// Separate v2 planning format; legacy release paths still reject inline drafts.
// Only a caller that atomically revalidates the current D1 approval may persist this contract.
export function inlinePreparationIdentity(document,draft){
 const slug=draft.data.slug;
 if(document.kind!=='article'||!['education','research','legislation','procedure','institution'].includes(draft.data.type)||typeof slug!=='string'||['editorial-workflow-test','premium-workflow-test','testing-image-upload','image-test-2'].includes(slug)||slug.startsWith('rr-test-'))invalid('Supported non-synthetic public article required');
 const refs=parseInlineDraft(draft.body);
 if(!refs.length||!validateInlineBinding(refs,draft.data.inlineMedia))invalid('Exact revision-bound inline images required');
 if(draft.data.inlineImages!==undefined||draft.data.featuredImage!==undefined)invalid('Public media metadata cannot be supplied in a private revision');
 return identityCore(document,draft,'public');
}
function inlineSnapshot(asset,ref){
 if(!asset||asset.id!==ref.id||asset.sha256!==ref.sha256||asset.version!==ref.version||!sha(asset.sha256)||!['image/png','image/jpeg','image/webp'].includes(asset.mime)||!Number.isSafeInteger(asset.bytes)||asset.bytes<24||asset.bytes>5*1024*1024||!Number.isSafeInteger(asset.width)||!Number.isSafeInteger(asset.height)||asset.width<1||asset.height<1||asset.width>6000||asset.height>6000||asset.width*asset.height>24000000||!clean(asset.title,160)||!clean(asset.alt_text,500)||!clean(asset.caption,500,true)||!clean(asset.credit,300)||!clean(asset.rights_note,1000))invalid('Exact registered image metadata required');
 return {id:asset.id,sha256:asset.sha256,version:asset.version,mime:asset.mime,bytes:asset.bytes,width:asset.width,height:asset.height,title:asset.title,alt:asset.alt_text,caption:asset.caption,credit:asset.credit,rights:asset.rights_note};
}
const validNote=note=>typeof note==='string'&&note.trim().length>0&&note.length<=4000;
export function inlinePreparationContract({releaseId,identity,document,draft,review,evidence,evidenceHash,assets,actorId,now}){
 validateBinding({releaseId,document,draft,review,evidenceHash,actorId,now});
 const expected=inlinePreparationIdentity(document,draft);
 if(JSON.stringify(identity)!==JSON.stringify(expected))invalid('Release identity mismatch');
 if(evidence?.releaseScope!=='public-release')invalid('Explicit public approval required');
 const refs=parseInlineDraft(draft.body),binding=draft.data.inlineMedia;
 if(!Array.isArray(assets)||!Array.isArray(evidence.inlineMedia)||evidence.inlineMedia.length!==refs.length)invalid('Exact per-placement image evidence required');
 const required=[...binding];
 const featuredRef=draft.data.featuredMedia;
 if(featuredRef!==undefined){
  if(!featuredRef||typeof featuredRef.id!=='string'||!sha(featuredRef.sha256)||!Number.isSafeInteger(featuredRef.version??1))invalid('Invalid featured image binding');
  const f={...featuredRef,version:featuredRef.version??1};
  if(!required.some(r=>r.id===f.id&&r.version===f.version))required.push(f);
  else if(!required.some(r=>r.id===f.id&&r.version===f.version&&r.sha256===f.sha256))invalid('Conflicting featured image binding');
 }
 if(assets.length!==required.length)invalid('Exact unique image registry inventory required');
 const snapshots=new Map();
 for(const ref of required){
  const matches=assets.filter(a=>a?.id===ref.id&&a.version===ref.version);
  if(matches.length!==1)invalid('Exact unique image registry inventory required');
  snapshots.set(ref.id+':'+ref.version,inlineSnapshot(matches[0],ref));
 }
 const placements=refs.map((ref,i)=>{
  const image=snapshots.get(ref.key),proof=evidence.inlineMedia[i];
  if(!proof||proof.occurrence!==i+1||!validNote(proof.note)||Object.keys(image).some(k=>proof[k]!==image[k]))invalid('Exact per-placement image evidence required');
  return {occurrence:i+1,image};
 });
 let featured=null;
 if(featuredRef!==undefined){
  featured=snapshots.get(featuredRef.id+':'+(featuredRef.version??1));
  const proof=evidence.featuredMedia;
  if(!proof||proof.id!==featured.id||proof.sha256!==featured.sha256||(proof.version??1)!==featured.version||!validNote(proof.note))invalid('Exact featured image evidence required');
 }else if(evidence.featuredMedia!==undefined)invalid('Unexpected featured image evidence');
 return {schema:'rr.inline-media-preparation.v1',state:'private-preparation-only',releaseId,documentId:document.id,contentKey:identity.contentKey,slug:identity.slug,target:'public',publicPath:identity.publicPath,destination:identity.destination,revisionSha256:draft.hash,reviewId:review.id,reviewPlanSha256:document.review_plan_hash,reviewEvidenceSha256:evidenceHash,generation:document.generation,requestedBy:actorId,reviewedAt:review.created_at,preparedAt:now,sourceKeys:draft.sources.map(s=>s.key),featured,placements,profile:'rr.webp.v1'};
}
