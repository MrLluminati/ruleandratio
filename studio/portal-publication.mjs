// Internal preparation stage only. Staff-side; never import into the public reader.
import {validatePublicSnapshot,articlePath,publicPayloadHash} from '../publishing/public-catalogue.mjs';
import {prepareServerDerivatives,storeServerDerivative,specs} from '../publishing/server-media.mjs';
import {parseInlineDraft} from './inline-draft.mjs';
import {loadPortalApproval,assertPortalApprovalCurrent} from './editorial-workspace.mjs';

const fail=message=>{throw Object.assign(Error(message),{status:422})};
const ensure=(v,message)=>{if(!v)fail(message)};
const key=image=>image.id+':'+image.version;
const metadata=image=>({alt:image.alt,caption:image.caption,credit:image.credit});
const allowed=new Set(['title','description','slug','type','areas','jurisdiction','author','authorType','sources','draft','seo','statuteRefs','featuredMedia','inlineMedia']);
export function portalSources(approval){
 const items=new Map();
 if(approval.featured)items.set(key(approval.featured),{source:approval.featured,thumbnail:true});
 for(const p of approval.placements){
  const source=p.image,k=key(source),old=items.get(k);
  ensure(!old||JSON.stringify(old.source)===JSON.stringify(source),'Conflicting reviewed source metadata');
  if(!old)items.set(k,{source,thumbnail:false});
 }
 return items;
}
export function assemblePortalSnapshot(approval,derivatives){
 const {draft,featured,placements,binding}=approval,d=draft.data;
 ensure(Object.keys(d).every(k=>allowed.has(k)),'Unsupported draft metadata must be resolved before portal publication');
 ensure(articlePath(d.type,d.slug)===binding.publicPath&&d.slug===binding.slug,'Public route binding mismatch');
 const needed=portalSources(approval);
 ensure(derivatives instanceof Map&&derivatives.size===needed.size,'Exact derivative inventory required');
 for(const [k,entry] of needed){
  const pair=derivatives.get(k);
  ensure(Array.isArray(pair)&&pair.length===(entry.thumbnail?2:1)&&pair[0]?.variant==='featured'&&(!entry.thumbnail||pair[1]?.variant==='thumbnail'),'Exact derivative variants required');
 }
 const refs=parseInlineDraft(draft.body);
 ensure(refs.length===placements.length&&placements.every((p,i)=>p.occurrence===i+1&&refs[i].key===key(p.image)),'Reviewed inline placements differ from draft');
 let index=0;
 const body=refs.length?draft.body.replace(/\r\n?/g,'\n').split('\n').map(line=>/^(\[\[rr-inline-image:)[^\]]+\]\]$/.test(line)?'[[rr-public-inline:'+(++index)+']]':line).join('\n'):draft.body;
 ensure(index===refs.length,'Inline conversion incomplete');
 const payload={schema:needed.size?'rr.public-article.v2':'rr.public-article.v1',slug:d.slug,type:d.type,title:d.title,description:d.description,areas:d.areas,jurisdiction:d.jurisdiction,author:d.author,authorType:d.authorType??'Person',reviewer:approval.reviewer,reviewedAt:new Date(approval.reviewedAt*1000).toISOString().slice(0,10),sources:draft.sources.map(s=>({title:s.title,url:s.url,kind:s.kind,...(s.pinpoint?{pinpoint:s.pinpoint}:{})})),body};
 if(d.seo!==undefined)payload.seo=d.seo;
 if(d.statuteRefs!==undefined)payload.statuteRefs=d.statuteRefs;
 if(featured){const [full,thumb]=derivatives.get(key(featured));payload.featuredImage={featured:full,thumbnail:thumb,...metadata(featured)}}
 if(placements.length)payload.inlineImages=placements.map(p=>({image:derivatives.get(key(p.image))[0],...metadata(p.image)}));
 return validatePublicSnapshot(payload);
}
// In-memory shape check BEFORE paid transformations. Dummy references are never
// returned, stored or activated. Real bytes and hashes are checked afterwards.
export function preflightPortalSnapshot(approval){
 const sample=new Map();
 for(const [k,{source,thumbnail}] of portalSources(approval)){
  sample.set(k,(thumbnail?specs:[specs[0]]).map(spec=>{
   const scale=Math.min(1,spec.edge/Math.max(source.width,source.height));
   return {variant:spec.name,sha256:source.sha256,bytes:24,mime:'image/webp',width:Math.max(1,Math.round(source.width*scale)),height:Math.max(1,Math.round(source.height*scale)),src:'/portal-media/'+spec.name+'-'+source.sha256+'.webp'};
  }));
 }
 return assemblePortalSnapshot(approval,sample);
}
export async function preparePortalSnapshot({staffDb,actor,documentId,expected,now,privateBucket,images,publicDb,derivativeBucket,accountStorage}){
 const approval=await loadPortalApproval(staffDb,actor,documentId,expected,now);
 preflightPortalSnapshot(approval);
 const authorize=()=>assertPortalApprovalCurrent(staffDb,actor,approval.binding),derivatives=new Map();
 for(const [k,{source,thumbnail}] of portalSources(approval)){
  const outputs=await prepareServerDerivatives({source,privateBucket,images,budgetDb:publicDb,accountStorage,authorize,now,thumbnail});
  const stored=[];
  for(const output of outputs)stored.push(await storeServerDerivative(derivativeBucket,output,authorize));
  derivatives.set(k,stored);
 }
 const payload=assemblePortalSnapshot(approval,derivatives),payloadJson=JSON.stringify(payload),payloadSha256=await publicPayloadHash(payloadJson);
 await authorize();
 // Private service result, not an activation or a browser response. The next
 // phase must revalidate and acquire an atomic staff-side publication lock,
 // then implement recoverable public D1 activation and audit reconciliation.
 return {binding:approval.binding,payload,payloadJson,payloadSha256};
}
