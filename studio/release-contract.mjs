import {stringify} from 'yaml';
// Pure construction: caller must load and validate current approval and reserve identity atomically.
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const id=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,79}$/.test(s);
const sections={news:'news',judgment:'judgments',legislation:'bare-acts',procedure:'procedures',research:'research',education:'education',institution:'institutions'};
function invalid(message){throw Object.assign(Error(message),{status:422})}
export function releaseIdentity(document,draft,target){
 if(draft.data.featuredMedia!==undefined)invalid('Featured image delivery is not enabled; release preparation is blocked until a supported media handoff exists');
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
export function releaseContract({releaseId,identity,document,draft,review,evidenceHash,candidateHash,actorId,now}){
 if(!id(releaseId)||!id(document.id)||!id(review.id)||!id(actorId)||!sha(draft.hash)||!sha(document.review_plan_hash)||!sha(evidenceHash)||document.status!=='approved'||document.current_review_id!==review.id||document.current_revision_hash!==draft.hash||review.document_id!==document.id||review.revision_hash!==draft.hash||review.review_plan_hash!==document.review_plan_hash||review.decision!=='approved'||!Number.isSafeInteger(document.generation)||document.generation<0||!Number.isSafeInteger(now)||!Number.isSafeInteger(review.created_at)||review.created_at>now)invalid('Release approval binding is invalid');
 const expected=releaseIdentity(document,draft,identity.target);
 if(JSON.stringify(identity)!==JSON.stringify(expected))invalid('Release identity mismatch');
 if(identity.target==='public'?!sha(candidateHash):candidateHash!==null)invalid('Invalid artifact hash for release target');
 if(!draft.sources.some(s=>s.kind==='primary')||draft.sources.some(s=>!sha(s.key)||s.kind==='primary'&&!s.pinpoint))invalid('Primary sources and pinpoints required');
 return {schema:'rr.release.v1',releaseId,state:'prepared-not-published',documentId:document.id,contentKey:identity.contentKey,slug:identity.slug,title:draft.data.title,kind:identity.kind,target:identity.target,publicPath:identity.publicPath,destination:identity.destination,revisionSha256:draft.hash,reviewId:review.id,reviewPlanSha256:document.review_plan_hash,reviewEvidenceSha256:evidenceHash,sourceKeys:draft.sources.map(s=>s.key),generation:document.generation,requestedBy:actorId,reviewedAt:review.created_at,preparedAt:now,artifactSha256:candidateHash};
}

// Reconstruct the exact public artifact from reviewed bytes and the original preparation time.
export function publicCandidate(document,draft,review,evidence,preparedAt){
 if(draft.data.featuredMedia!==undefined)invalid('Private featured media cannot be exported');
 const day=seconds=>new Date(seconds*1000).toISOString().slice(0,10);
 const data={...draft.data,draft:false,reviewer:evidence.reviewerName,reviewedAt:day(review.created_at)};
 if(document.kind!=='statute')data.publishedAt=day(preparedAt);
 if(document.kind==='news')data.news={...data.news,verification:'verified'};
 return document.kind==='statute'?JSON.stringify(data,null,2)+'\n':'---\n'+stringify(data)+'---\n'+draft.body;
}
