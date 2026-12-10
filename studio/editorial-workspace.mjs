import {parseInlineDraft,hasInlineDraft,blockInlineRelease,validateInlineBinding,uniqueInlineRefs,renderInlineDraft,inlineEvidence} from './inline-draft.mjs';
import {parseDocument} from 'yaml';
import {publicationStates,publicationHistory,parseHistoryPage,classifyCollection,deliveryScanLimit,currentPublicPreparation} from './publication-status.mjs';
import {mediaRoute,verifiedMediaResponse,mediaVisible,uploadForm} from './media-workspace.mjs';
import {validArticleSeo} from '../src/lib/article-seo.mjs';
import MarkdownIt from 'markdown-it';
import {canStaff} from './permissions.mjs';
import {releaseIdentity,releaseContract,publicCandidate,mediaPreparationIdentity,mediaPreparationContract,inlinePreparationIdentity,inlinePreparationContract} from './release-contract.mjs';
import {canStructure,structuredFields,structuredSource} from './structured-authoring.mjs';
import {authoringClient} from './visual-authoring.mjs';
import {studioLayout as layout,esc,statusNames,kindNames,state,date,shortHash,link,documentRows,documentTabs,publicationBadge,publicationPanel,deploymentHistoryPanel,publicReleaseControls} from './editorial-ui.mjs';

const md=new MarkdownIt({html:false,linkify:false}).disable('image');
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const uuid=()=>crypto.randomUUID();
const isId=s=>typeof s==='string'&&/^[a-z0-9-]{1,80}$/.test(s);
const isMediaId=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s);
const isHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const clean=(s,max=1000)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
const boss=a=>a.role==='owner'||a.role==='admin';
const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
const first=(db,sql,...args)=>statement(db,sql,...args).first();
const all=async(db,sql,...args)=>(await statement(db,sql,...args).all()).results;
function problem(message,status=400){throw Object.assign(Error(message),{status})}
const common=['Primary-source authenticity','Legal accuracy','Current law and jurisdiction','Rights, privacy and reporting restrictions','Publication copy','Internal references'];
const specific={article:['Provision or topic scope','Practical guidance and authorities'],judgment:['Case metadata and pinpoints','Ratio and separate opinions','Subsequent judicial treatment'],statute:['Verbatim text and provenance','Versions, commencement and savings','Coverage and original commentary'],news:['Event date and primary document','Reporting distinguished from holding','Corrections and digest references']};
function safeURL(s){try{const u=new URL(s);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password}catch{return false}}
export async function inspectDraft(kind,raw){
 if(!Object.hasOwn(specific,kind)||!clean(raw,350000)||new TextEncoder().encode(raw).length>500000)problem('Invalid kind or oversized draft');
 let data,body='';
 try{
  if(kind==='statute')data=JSON.parse(raw);
  else{
   const m=raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/);
   if(!m)problem('Markdown requires YAML front matter');
   const doc=parseDocument(m[1],{uniqueKeys:true});if(doc.errors.length)problem('Invalid YAML metadata');
   data=doc.toJS({maxAliasCount:20});body=m[2];
  }
 }catch(e){problem(e.status?e.message:'Invalid draft source')}
 if(!data||typeof data!=='object'||Array.isArray(data)||!clean(data.title,300)||data.draft!==true||!isId(data.slug))problem('Title, stable slug and explicit draft:true required');
 if(data.reviewer!==undefined||data.reviewedAt!==undefined||data.publishedAt!==undefined)problem('Approval/publication metadata belongs in the review workflow');
 if(kind!=='statute'&&(!clean(data.description,1500)||!clean(data.author,300)||!clean(data.jurisdiction,200)||!Array.isArray(data.areas)||!data.areas.length||!clean(body,350000)))problem('Description, author, jurisdiction, subjects and article body required');
 if(kind==='judgment'&&data.type!=='judgment'||kind==='news'&&data.type!=='news'||kind==='article'&&!['education','research','legislation','procedure','institution'].includes(data.type))problem('Content type must match document kind');
 if(kind!=='statute'&&!validArticleSeo(data.seo))problem('Invalid article SEO metadata',422);
 if(data.inlineImages!==undefined)problem('Public inline image metadata is not supported yet',422);
 const inlineRefs=parseInlineDraft(body),inlineBound=validateInlineBinding(inlineRefs,data.inlineMedia);
 if(inlineRefs.length&&kind!=='article')problem('Inline images require a structured article',422);
 if(data.featuredImage!==undefined)problem('Public featured image metadata belongs in verified release preparation',422);
 if(data.featuredMedia!==undefined){
  const m=data.featuredMedia;
  if(kind!=='article'||!m||typeof m!=='object'||Array.isArray(m)||!Object.keys(m).every(k=>['id','sha256','version'].includes(k))||!isMediaId(m.id)||!isHash(m.sha256)||m.version!==undefined&&(!Number.isSafeInteger(m.version)||m.version<1))problem('Invalid private featured image reference',422);
 }
 if(kind==='news'&&data.news?.verification==='verified')problem('News verification belongs in the review workflow');
 let entries;
 if(kind==='statute'){
  if(!Array.isArray(data.provisions)||!data.provisions.length)problem('Statute requires provisions');
  entries=[data.source,...data.provisions.flatMap(p=>Array.isArray(p.versions)?p.versions.map(v=>v.source):[]),...(data.amendments??[]).map(a=>a.source),...(data.instruments??[]).map(i=>i.source)].filter(Boolean).map(s=>({...s,kind:'primary'}));
 }else entries=data.sources??[];
 if(!Array.isArray(entries)||entries.length>100)problem('Invalid source list');
 const sources=[];
 for(const s of entries){
  if(!s||!clean(s.title,500)||!safeURL(s.url)||!['primary','secondary'].includes(s.kind)||s.pinpoint!==undefined&&!clean(s.pinpoint,1000))problem('Invalid source metadata');
  const record={title:s.title,url:s.url,kind:s.kind,pinpoint:s.pinpoint??''};
  record.key=await hash(JSON.stringify(record));
  if(!sources.some(x=>x.key===record.key))sources.push(record);
 }
 return {data,body,sources,inlineRefs,inlineBound,hash:await hash(raw)};
}
async function planFor(kind,extra){
 const extras=extra.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(extras.length>20||extras.some(s=>s.length>500))problem('At most 20 additional review issues, 500 characters each');
 const plan=[...new Set([...common,...specific[kind],...extras])];
 return {plan,hash:await hash(JSON.stringify(plan))};
}
function validateEvidence(draft,plan,form){
 if(!draft.sources.some(s=>s.kind==='primary')||draft.sources.some(s=>s.kind==='primary'&&!s.pinpoint))problem('A primary source and all primary pinpoints are required',422);
 if(/(?:^|\n)##\s+(?:Editorial verification pending|Verification before publication|Verification pending|Before publication|Editorial caution)\s*(?:\r?\n|$)/i.test(draft.body))problem('Resolve internal editorial verification sections before approval',422);
 if(draft.data.type==='judgment'&&(!draft.data.judgment?.judgmentUrl||!draft.sources.some(s=>s.kind==='primary'&&s.url===draft.data.judgment.judgmentUrl)))problem('Judgment needs a matching primary judgment source',422);
 if(draft.data.provisions&&(!draft.data.status||draft.data.provisions.some(p=>!clean(p.commentary,100000)||!Array.isArray(p.versions)||!p.versions.length)))problem('Statute needs recorded status, reviewed versions and original commentary',422);
 const checks=plan.map((label,i)=>{const note=form.get('check-note-'+i);if(form.get('check-'+i)!=='yes'||!clean(note,4000))problem('Unresolved review issue: '+label,422);return {label,note}});
 const sources=draft.sources.map(s=>{const note=form.get('source-note-'+s.key);if(form.get('source-'+s.key)!=='yes'||!clean(note,4000))problem('Unverified source: '+s.title,422);return {key:s.key,note}});
 return {checks,sources};
}
async function readForm(req){
 if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))problem('Form encoding required',415);
 const reader=req.body?.getReader();if(!reader)problem('Missing form');
 const decoder=new TextDecoder();let bytes=0,body='';
 while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1800000){await reader.cancel();problem('Request too large',413)}body+=decoder.decode(value,{stream:true})}
 body+=decoder.decode();const form=new URLSearchParams(body);
 for(const k of new Set(form.keys()))if(form.getAll(k).length!==1)problem('Duplicate form field');
 return form;
}
const activeSQL="EXISTS (SELECT 1 FROM staff_accounts a WHERE a.id=? AND a.status='active' AND a.role=?)";
const accessSQL="( ? IN ('owner','admin') OR EXISTS (SELECT 1 FROM editorial_assignments x WHERE x.document_id=d.id AND x.staff_id=? AND x.capability=?))";
async function mutation(db,actor,guard,params,writes,action,id,revision,now,details={}){
 const tx=uuid();
 // D1 batch is transactional; guard CHECK violation rolls back all writes.
 const statements=[statement(db,'INSERT INTO studio_mutation_guards(id,allowed) VALUES (?,CASE WHEN '+activeSQL+' AND ('+guard+') THEN 1 ELSE 0 END)',tx,actor.id,actor.role,...params),...writes,statement(db,'INSERT INTO audit_events(id,actor_staff_id,action,target_key,revision_hash,occurred_at,details_json) VALUES (?,?,?,?,?,?,?)',uuid(),actor.id,action,id,revision,now,JSON.stringify(details)),statement(db,'DELETE FROM studio_mutation_guards WHERE id=?',tx)];
 try{await db.batch(statements)}catch{problem('Write rejected or record changed. Reload the document before retrying.',409)}
}
const form=(action,body,button)=>'<form method="post" action="'+esc(action)+'">'+body+'<button type="submit">'+esc(button)+'</button></form>';
const namedForm=(id,action,body)=>'<form id="'+esc(id)+'" method="post" action="'+esc(action)+'">'+body+'</form>';
const editorialActions=(label,review=false,editorLink='')=>'<div class="editorial-actionbar">'+(editorLink?'<div class="editor-mode-link">'+editorLink+'</div>':'')+'<div class="actions"><button type="submit" form="article-edit-form">'+esc(label)+'</button>'+(review?'<button type="submit" form="article-review-form" class="button secondary">Submit for legal review</button>':'')+'</div>'+(review?'<small data-review-save-note>Save changes before requesting legal review.</small>':'')+'</div>';
const input=(name,label,value='',type='text')=>'<label>'+esc(label)+'<input type="'+esc(type)+'" name="'+esc(name)+'" value="'+esc(value)+'" required></label>';
const area=(name,label,value='')=>'<label for="field-'+esc(name)+'">'+esc(label)+'</label><textarea id="field-'+esc(name)+'" name="'+esc(name)+'" rows="5">\n'+esc(value)+'</textarea>';
const hidden=(name,value)=>'<input type="hidden" name="'+esc(name)+'" value="'+esc(value)+'">';
const verifyBox=(name,label)=>'<label class="check"><input type="checkbox" name="'+esc(name)+'" value="yes"> '+esc(label)+'</label>';
const approvalScopeFields=(kind,{inline=false,synthetic=false}={})=>'<fieldset class="approval-scope"><legend>Publication approval scope</legend><p class="muted">Choose one. Scope applies only when approving the exact revision; returning for corrections never authorizes release.</p><label class="check"><input type="radio" name="releaseScope" value="restricted" checked required><span><strong>Restricted review</strong><br>No public or premium publication authorization.</span></label>'+(synthetic?'':'<label class="check"><input type="radio" name="releaseScope" value="public-release"><span><strong>Public publication</strong><br>I expressly approve this exact revision for public publication.</span></label>')+(kind==='statute'||inline||synthetic?'':'<label class="check"><input type="radio" name="releaseScope" value="premium-release"><span><strong>Premium members only</strong><br>I expressly approve this exact revision for entitled premium members only.</span></label>')+'</fieldset>';
const path=id=>'/studio/doc/'+id;
const go=url=>new Response(null,{status:303,headers:{location:url,'cache-control':'no-store, private','referrer-policy':'no-referrer'}});
async function getDoc(db,actor,id){
 const d=await first(db,'SELECT d.*,r.content,r.author_id FROM editorial_documents d JOIN editorial_revisions r ON r.document_id=d.id AND r.sha256=d.current_revision_hash WHERE d.id=?',id);
 if(!d)problem('Document not found',404);
 const capabilities=(await all(db,'SELECT capability FROM editorial_assignments WHERE document_id=? AND staff_id=?',id,actor.id)).map(x=>x.capability);
 const ctx={document:d,assignedCapabilities:capabilities};
 if(!canStaff(actor,'document:read',ctx))problem('Document not found',404);
 return {d,ctx};
}
async function selectedAsset(db,draft){
 const ref=draft.data.featuredMedia;if(!ref)return null;
 const asset=await first(db,'SELECT a.id,a.sha256,a.mime,a.bytes,a.width,a.height,a.uploaded_by,m.version,m.title,m.alt_text,m.caption,m.credit,m.rights_note FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id WHERE a.id=? AND a.sha256=? AND m.version=?',ref.id,ref.sha256,ref.version??1);
 if(!asset)problem('Saved featured image is unavailable or its registry binding is invalid',409);
 return asset;
}
async function resolveFeatured(db,actor,form,bucket,draft){
 if(!form.has('featured-media'))return undefined;
 if(!boss(actor)&&actor.role!=='author')problem('Access denied',403);
 const value=form.get('featured-media');
 if(value==='')return null;
 const [id,v,...extra]=value.split(':'),version=Number(v);
 if(extra.length||!isMediaId(id)||!Number.isSafeInteger(version)||version<1||String(version)!==v||!bucket)problem('Select an available private media asset',422);
 const previous=draft?.data.featuredMedia;
 if(previous?.id===id&&(previous.version??1)===version){
  await verifiedMediaResponse(bucket,await selectedAsset(db,draft));
  return previous;
 }
 const asset=await first(db,'SELECT * FROM staff_media_current WHERE id=? AND version=?',id,version);
 if(!mediaVisible(asset,actor))problem('Featured image not found or metadata changed',422);
 await verifiedMediaResponse(bucket,asset);
 return {id:asset.id,sha256:asset.sha256,version:asset.version};
}
// Immutable registry versions are already protected by the 0018/0020 triggers.
async function inlineAsset(db,ref){
 const asset=await first(db,'SELECT a.id,a.sha256,a.mime,a.bytes,a.width,a.height,a.uploaded_by,m.version,m.title,m.alt_text,m.caption,m.credit,m.rights_note FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id WHERE a.id=? AND m.version=?',ref.id,ref.version);
 if(!asset||ref.sha256&&asset.sha256!==ref.sha256)problem('Saved inline image registry binding is invalid',409);
 return asset;
}
async function inlineGuard(db,actor,bucket,refs,prior=null){
 if(!refs.length)return {sql:'',args:[],binding:null};
 if(!bucket||(!boss(actor)&&actor.role!=='author'))problem('Inline image storage or access unavailable',422);
 const args=[],binding=[];let sql='';
 for(const ref of uniqueInlineRefs(refs)){
  const saved=prior?.data.inlineMedia?.find(r=>r.id===ref.id&&r.version===ref.version);
  const asset=saved?await inlineAsset(db,saved):await first(db,'SELECT * FROM staff_media_current WHERE id=? AND version=?',ref.id,ref.version);
  if(!saved&&!mediaVisible(asset,actor))problem('Inline image unavailable or metadata changed; replace or remove it',422);
  await verifiedMediaResponse(bucket,asset);
  binding.push({id:asset.id,sha256:asset.sha256,version:asset.version});
  if(saved){sql+=" AND EXISTS(SELECT 1 FROM staff_media_assets a JOIN staff_media_metadata m ON a.id=m.asset_id WHERE a.id=? AND a.sha256=? AND m.version=?)";args.push(asset.id,asset.sha256,asset.version)}
  else{sql+=" AND EXISTS(SELECT 1 FROM staff_media_current WHERE id=? AND sha256=? AND version=? AND (? IN ('owner','admin') OR approved=1 OR uploaded_by=?))";args.push(asset.id,asset.sha256,asset.version,actor.role,actor.id)}
 }
 return {sql,args,binding};
}
async function savedInlineAssets(db,draft,{bucket=null,verify=false}={}){
 if(!draft.inlineRefs.length)return [];
 if(verify&&!draft.inlineBound)problem('Save the draft again to bind inline image metadata before review',422);
 if(verify&&!bucket)problem('Private media storage unavailable',503);
 const assets=new Map();
 for(const ref of uniqueInlineRefs(draft.inlineRefs)){
  const binding=draft.data.inlineMedia?.find(r=>r.id===ref.id&&r.version===ref.version);
  const asset=await inlineAsset(db,binding??ref);
  if(verify)await verifiedMediaResponse(bucket,asset);
  assets.set(ref.key,asset);
 }
 return draft.inlineRefs.map(r=>assets.get(r.key));
}
const inlineImagePath=(id,revision,index)=>path(id)+'/inline-image?revision='+revision+'&index='+index;
const inlineFigure=(asset,id,revision,index)=>'<figure class="featured-proof inline-proof"><img src="'+esc(inlineImagePath(id,revision,index))+'" alt="'+esc(asset.alt_text)+'" width="'+asset.width+'" height="'+asset.height+'"><figcaption><strong>'+esc(asset.title)+'</strong>'+(asset.caption?'<br>'+esc(asset.caption):'')+'<br>Alternative text: '+esc(asset.alt_text)+'<br>Credit: '+esc(asset.credit)+'<br>Rights: '+esc(asset.rights_note)+'<br>Metadata version: '+asset.version+'</figcaption></figure>';
const featuredFigure=(asset,id,revision)=>asset?'<figure class="featured-proof"><img src="'+path(id)+'/featured-image?revision='+esc(revision)+'" alt="'+esc(asset.alt_text)+'"><figcaption><strong>'+esc(asset.title)+'</strong>'+(asset.caption?'<br>'+esc(asset.caption):'')+'<br>Alternative text: '+esc(asset.alt_text)+'<br>Credit: '+esc(asset.credit)+'<br>Rights: '+esc(asset.rights_note)+'<br>Metadata version: '+asset.version+'</figcaption></figure>':'';
async function featuredEditor(db,actor,bucket,draft,d,asset){
 const saved=asset?featuredFigure(asset,d.id,d.current_revision_hash):'';
 if(!boss(actor)&&actor.role!=='author')return saved+'<p class="muted">Featured image selection is not available.</p>';
 if(!bucket)return saved+'<p class="warning">Private media binding unavailable.</p>';
 const rows=await all(db,"SELECT id,title,alt_text,caption,credit,rights_note,width,height,version,approved FROM staff_media_current WHERE (? IN ('owner','admin') OR approved=1 OR uploaded_by=?) ORDER BY created_at DESC,id LIMIT 200",actor.role,actor.id);
 const historical=asset&&!rows.some(r=>r.id===asset.id&&r.version===asset.version);
 if(historical)rows.unshift({...asset,title:asset.title+' (saved version)',approved:0});
 const currentValue=asset?asset.id+':'+asset.version:'';
 const options=rows.map(r=>{
  const value=r.id+':'+r.version,isHistorical=historical&&value===currentValue;
  const image=isHistorical?path(d.id)+'/featured-image?revision='+d.current_revision_hash:'/studio/media/'+r.id+'/image';
  return '<button type="button" class="media-picker-tile" data-media-option="'+esc(value)+'" data-media-title="'+esc(r.title)+'" data-media-caption="'+esc(r.caption??'')+'" data-media-credit="'+esc(r.credit??'')+'" data-media-rights="'+esc(r.rights_note??'')+'" aria-pressed="false" aria-label="Select '+esc(r.title)+'"><img data-picker-src="'+esc(image)+'" width="'+r.width+'" height="'+r.height+'" alt="'+esc(r.alt_text)+'"><span>'+esc(r.title)+'</span><small>'+esc(r.width)+' × '+esc(r.height)+(isHistorical?' · Saved version':r.approved?'':' · Pending')+'</small></button>';
 }).join('');
 const picker='<div data-featured-picker hidden><div class="featured-selection-summary" data-featured-summary aria-live="polite"></div><div class="actions"><button type="button" data-open-featured-picker aria-haspopup="dialog" aria-controls="featured-picker-dialog">Choose image</button><button type="button" class="button secondary" data-featured-upload aria-haspopup="dialog" aria-controls="media-upload-dialog">Upload image</button><button type="button" class="button secondary" data-remove-featured>Remove image</button></div><dialog class="media-dialog featured-picker-dialog" id="featured-picker-dialog" aria-labelledby="featured-picker-title"><div class="heading-row"><h2 id="featured-picker-title">Choose featured image</h2><button type="button" class="button secondary" data-close-featured>Close</button></div><p class="muted">Choose an image available to you. Save the article to attach it to this revision.</p><label>Search images<input type="search" aria-label="Search images" data-picker-search placeholder="Search by image title" maxlength="160"></label><div class="media-picker-grid" data-picker-grid>'+options+'</div><p data-picker-empty hidden>No matching images.</p><div class="actions"><button type="button" class="button secondary" data-picker-prev>Previous</button><span data-picker-count class="muted" aria-live="polite"></span><button type="button" class="button secondary" data-picker-next>Next</button></div><div class="actions"><button type="button" data-confirm-featured>Use selected image</button><button type="button" class="button secondary" data-picker-upload>Upload image</button></div></dialog></div>';
 return (saved?'<div class="saved-featured-preview"><p class="muted">Saved revision image</p>'+saved+'</div>':'')+picker+'<div data-featured-fallback><label for="featured-media">Featured image selection</label><select id="featured-media" name="featured-media"><option value="">No featured image</option>'+rows.map(r=>'<option value="'+esc(r.id+':'+r.version)+'"'+(asset?.id===r.id&&asset.version===r.version?' selected':'')+'>'+esc(r.title)+' ('+esc(r.width)+' × '+esc(r.height)+', v'+r.version+(r.approved?'':', pending')+')</option>').join('')+'</select></div><p class="muted">Save the article to confirm your selection. Your own pending uploads can be attached for article review. Images remain private until an authorized publication handoff.</p>'+link('/studio/media','Manage media library');
}
function docGuard(d,actor,cap){
 return {sql:'EXISTS (SELECT 1 FROM editorial_documents d WHERE d.id=? AND d.current_revision_hash=? AND d.review_plan_hash=? AND d.status=? AND d.generation=? AND '+accessSQL+')',args:[d.id,d.current_revision_hash,d.review_plan_hash,d.status,d.generation,actor.role,actor.id,cap]};
}
// Read-only authorization for first-time portal publication. No route exposes
// this private object, and no existing release contract authorizes publication.
export function portalApprovalQuery(actor,binding){
 return {sql:"SELECT d.id FROM editorial_documents d JOIN editorial_revisions v ON v.document_id=d.id AND v.sha256=d.current_revision_hash JOIN editorial_reviews r ON r.id=d.current_review_id JOIN staff_accounts reviewer ON reviewer.id=r.reviewer_id WHERE d.id=? AND d.kind='article' AND d.status='approved' AND d.current_revision_hash=? AND d.generation=? AND d.review_plan_hash=? AND d.review_plan_json=? AND v.content=? AND r.id=? AND r.document_id=d.id AND r.decision='approved' AND r.revision_hash=d.current_revision_hash AND r.review_plan_hash=d.review_plan_hash AND r.reviewer_id=? AND r.created_at=? AND r.evidence_json=? AND reviewer.status='active' AND reviewer.role IN ('owner','admin','reviewer') AND "+activeSQL+" AND NOT EXISTS(SELECT 1 FROM editorial_release_identities i WHERE i.document_id=d.id OR i.slug=? OR i.public_path=?)",args:[binding.documentId,binding.revisionHash,binding.generation,binding.planHash,binding.planJson,binding.raw,binding.reviewId,binding.reviewerId,binding.reviewedAt,binding.evidenceJson,actor.id,actor.role,binding.slug,binding.publicPath]};
}
export async function assertPortalApprovalCurrent(db,actor,binding){
 if(!canStaff(actor,'studio:read')||!boss(actor)||!binding)problem('Administrator required',403);
 const {sql,args}=portalApprovalQuery(actor,binding);
 const row=await first(db,sql,...args);
 if(!row)problem('Current public approval changed or legacy release identity requires reconciliation',409);
 return true;
}
export async function loadPortalApproval(db,actor,id,expected,now){
 if(!canStaff(actor,'studio:read')||!boss(actor))problem('Administrator required',403);
 if(!Number.isSafeInteger(now)||now<=0||!isMediaId(id)||!expected)problem('Invalid publication request',422);
 const {d}=await getDoc(db,actor,id);
 if(d.kind!=='article'||d.status!=='approved'||!d.current_review_id||expected.revisionHash!==d.current_revision_hash||expected.planHash!==d.review_plan_hash||expected.reviewId!==d.current_review_id||expected.generation!==d.generation)problem('Current approved article revision required',409);
 const draft=await inspectDraft(d.kind,d.content),plan=JSON.parse(d.review_plan_json);
 if(draft.hash!==d.current_revision_hash||!Array.isArray(plan)||!plan.length||await hash(JSON.stringify(plan))!==d.review_plan_hash||[...common,...specific.article].some((label,i)=>plan[i]!==label))problem('Stored revision or review plan failed integrity check',409);
 const review=await first(db,"SELECT r.*,a.status AS reviewer_status,a.role AS reviewer_role FROM editorial_reviews r JOIN staff_accounts a ON a.id=r.reviewer_id WHERE r.id=? AND r.document_id=?",d.current_review_id,id);
 if(!review||review.reviewer_status!=='active'||!['owner','admin','reviewer'].includes(review.reviewer_role)||!Number.isSafeInteger(review.created_at)||review.created_at<1||review.created_at>now||!canStaff(actor,'publication:request',{document:{id:d.id,status:d.status,currentRevisionHash:d.current_revision_hash},currentReviewPlanHash:d.review_plan_hash,review:{decision:review.decision,documentId:review.document_id,revisionHash:review.revision_hash,reviewPlanHash:review.review_plan_hash},reviewStillValid:true}))problem('Current review unavailable or invalid',422);
 const evidence=JSON.parse(review.evidence_json);
 if(evidence?.releaseScope!=='public-release'||!clean(evidence.reviewerName,200)||!clean(evidence.summary,4000)||!Array.isArray(evidence.checks)||evidence.checks.length!==plan.length||plan.some((label,i)=>evidence.checks[i]?.label!==label||!clean(evidence.checks[i]?.note,4000))||!Array.isArray(evidence.sources)||evidence.sources.length!==draft.sources.length||draft.sources.some(s=>!evidence.sources.some(e=>e.key===s.key&&clean(e.note,4000)))||!draft.sources.some(s=>s.kind==='primary')||draft.sources.some(s=>s.kind==='primary'&&!s.pinpoint))problem('Explicit public review and complete review evidence required',422);
 if(/(?:^|\n)##\s+(?:Editorial verification pending|Verification before publication|Verification pending|Before publication|Editorial caution)\s*(?:\r?\n|$)/i.test(draft.body))problem('Resolve internal editorial verification sections',422);
 const slug=draft.data.slug;
 if(['editorial-workflow-test','premium-workflow-test','testing-image-upload','image-test-2'].includes(slug)||slug.startsWith('rr-test-'))problem('Synthetic content cannot be published',422);
 if(!canStructure(d.kind,draft))problem('Supported structured public article required',422);
 const commonInput={releaseId:uuid(),document:d,draft,review,evidence,evidenceHash:await hash(review.evidence_json),actorId:actor.id,now};
 let identity,featured=null,placements=[];
 if(draft.inlineRefs.length){
  identity=inlinePreparationIdentity(d,draft);
  const assets=[...new Map((await savedInlineAssets(db,draft)).map(a=>[a.id+':'+a.version,a])).values()];
  const selected=await selectedAsset(db,draft);
  if(selected&&!assets.some(a=>a.id===selected.id&&a.version===selected.version))assets.push(selected);
  const c=inlinePreparationContract({...commonInput,identity,assets});featured=c.featured;placements=c.placements;
 }else if(draft.data.featuredMedia){
  if(evidence.inlineMedia!==undefined)problem('Unexpected inline review evidence',422);
  identity=mediaPreparationIdentity(d,draft);
  featured=mediaPreparationContract({...commonInput,identity,asset:await selectedAsset(db,draft)}).image;
 }else{
  if(evidence.inlineMedia!==undefined||evidence.featuredMedia!==undefined)problem('Unexpected media review evidence',422);
  identity=releaseIdentity(d,draft,'public');
 }
 const binding={documentId:id,revisionHash:draft.hash,generation:d.generation,planHash:d.review_plan_hash,planJson:d.review_plan_json,raw:d.content,reviewId:review.id,reviewerId:review.reviewer_id,reviewedAt:review.created_at,evidenceJson:review.evidence_json,slug,publicPath:identity.publicPath};
 await assertPortalApprovalCurrent(db,actor,binding);
 return {binding,draft,reviewer:evidence.reviewerName,reviewedAt:review.created_at,featured,placements};
}

export async function editorialRoute(req,db,actor,now,mediaBucket=null,mediaMetrics={},portal=null){
 try{
  if(!canStaff(actor,'studio:read'))problem('Access denied',403);
  const url=new URL(req.url);
  if(req.method==='POST'&&(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site'))problem('Origin rejected',403);
  if(url.pathname==='/studio/media'||url.pathname.startsWith('/studio/media/'))return mediaRoute(req,db,actor,now,mediaBucket,mediaMetrics);
  const scope="(? IN ('owner','admin') OR EXISTS(SELECT 1 FROM editorial_assignments x WHERE x.document_id=d.id AND x.staff_id=?))",scopeArgs=[actor.role,actor.id];
  const createLink=boss(actor)?link('/studio/create','New publication','button'):'';
  if(url.pathname==='/studio/accounts'){
   if(!['GET','POST'].includes(req.method))problem('Method not allowed',405);
   const self=await first(db,"SELECT a.id,a.role,a.status,a.created_at,p.full_name,p.designation,p.biography,p.updated_at AS profile_updated_at FROM staff_accounts a LEFT JOIN staff_profile_details p ON p.staff_id=a.id WHERE a.id=? AND a.role=? AND a.status='active'",actor.id,actor.role);
   if(!self)problem('Access denied',403);
   const owner=canStaff(actor,'staff:manage'),view=url.searchParams.get('view')??'profile';
   if(req.method==='POST'){
    if(view!=='profile')problem('Method not allowed',405);
    const f=await readForm(req);
    if([...f.keys()].some(k=>!['action','fullName','designation','biography'].includes(k))||f.get('action')!=='save-profile')problem('Invalid profile request');
    const fullName=(f.get('fullName')??'').trim(),designation=(f.get('designation')??'').trim(),biography=(f.get('biography')??'').trim();
    if(!fullName||fullName.length>160||designation.length>120||biography.length>1500||/[\x00-\x1f\x7f]/.test(fullName+designation)||/[\x00\x0b\x0c\x7f]/.test(biography))problem('Provide a valid name and profile details within the field limits.');
    await mutation(db,actor,'1=1',[],[statement(db,'INSERT INTO staff_profile_details(staff_id,full_name,designation,biography,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(staff_id) DO UPDATE SET full_name=excluded.full_name,designation=excluded.designation,biography=excluded.biography,updated_at=excluded.updated_at',actor.id,fullName,designation,biography,now)],'staff-profile-updated',actor.id,null,now,{fields:['fullName','designation','biography']});
    return go('/studio/accounts?saved=1');
   }
   if(!['profile','staff'].includes(view))problem('Unknown account section',404);
   if(view==='staff'&&!owner)problem('Access denied',403);
   const fact=(label,value)=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>';
   const metric=(label,value)=>'<div><strong>'+esc(value)+'</strong><span>'+esc(label)+'</span></div>';
   const tabs='<nav class="tabs" aria-label="Account sections"><a href="/studio/accounts"'+(view==='profile'?' aria-current="page"':'')+'>My account</a>'+(owner?'<a href="/studio/accounts?view=staff"'+(view==='staff'?' aria-current="page"':'')+'>Staff accounts</a>':'')+'</nav>';
   if(view==='staff'){
    const pageRaw=url.searchParams.get('page')??'1',role=url.searchParams.get('role')??'all',status=url.searchParams.get('status')??'all';
    if(!/^[1-9][0-9]{0,5}$/.test(pageRaw)||!['all','owner','admin','author','reviewer'].includes(role)||!['all','active','disabled'].includes(status))problem('Invalid staff filter');
    const page=Number(pageRaw),limit=30;
    const totals=await first(db,"SELECT COUNT(*) AS n,SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active,SUM(CASE WHEN status='disabled' THEN 1 ELSE 0 END) AS disabled FROM staff_accounts");
    const where="(?='all' OR a.role=?) AND (?='all' OR a.status=?)",params=[role,role,status,status];
    const total=Number((await first(db,'SELECT COUNT(*) AS n FROM staff_accounts a WHERE '+where,...params))?.n??0);
    const rows=await all(db,'SELECT a.id,a.role,a.status,a.created_at,p.full_name,p.designation FROM staff_accounts a LEFT JOIN staff_profile_details p ON p.staff_id=a.id WHERE '+where+' ORDER BY a.created_at DESC,a.id LIMIT ? OFFSET ?',...params,limit,(page-1)*limit);
    const cells=rows.map(r=>'<tr><td><strong>'+esc(r.full_name||'Name not set')+(r.id===self.id?' (you)':'')+'</strong><br><small>'+esc(r.designation||'Designation not set')+'</small><br><small>'+esc(r.id)+'</small></td><td>'+esc(r.role)+'</td><td><span class="status '+esc(r.status)+'">'+esc(r.status)+'</span></td><td>'+esc(date(r.created_at))+'</td></tr>').join('')||'<tr><td colspan="4">No matching staff accounts.</td></tr>';
    const options=(values,selected)=>values.map(v=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(v==='all'?'All':v.charAt(0).toUpperCase()+v.slice(1))+'</option>').join('');
    const filters='<form class="filters" method="get" action="/studio/accounts">'+hidden('view','staff')+'<label>Role<select name="role">'+options(['all','owner','admin','author','reviewer'],role)+'</select></label><label>Status<select name="status">'+options(['all','active','disabled'],status)+'</select></label><button type="submit">Filter</button></form>';
    const pageLink=n=>'/studio/accounts?'+new URLSearchParams({view:'staff',role,status,page:String(n)});
    const directory='<section><h2>Staff accounts</h2><p class="muted">Owner-only directory. Access changes remain in the identity-provisioning workflow; this view is read-only.</p><div class="account-summary">'+metric('Total staff',totals.n)+metric('Active',totals.active??0)+metric('Disabled',totals.disabled??0)+'</div>'+filters+'<div class="actions"><span class="muted">'+esc(total)+' staff accounts · Page '+esc(page)+'</span>'+(page>1?link(pageLink(page-1),'Previous','button secondary'):'')+(page*limit<total?link(pageLink(page+1),'Next','button secondary'):'')+'</div><div class="account-directory"><table><thead><tr><th scope="col">Staff profile</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Created (UTC)</th></tr></thead><tbody>'+cells+'</tbody></table></div></section>';
    return layout('Accounts',tabs+directory,200,{actor,active:'staff-accounts',breadcrumb:'Accounts / Staff accounts'});
   }
   const counts=await first(db,'SELECT (SELECT COUNT(*) FROM editorial_revisions WHERE author_id=?) AS revisions,(SELECT COUNT(*) FROM editorial_reviews WHERE reviewer_id=?) AS reviews,(SELECT COUNT(DISTINCT document_id) FROM editorial_assignments WHERE staff_id=?) AS assigned',actor.id,actor.id,actor.id);
   const privileges=[['Create publications',canStaff(actor,'document:create')?'Allowed':'Not allowed'],['Edit and review',boss(actor)?'Workspace-wide, subject to document state':self.role==='author'?'Edit assigned drafts only':'Review assigned documents only'],['Prepare releases',boss(actor)?'Approved revisions only':'Not allowed'],['Manage staff access',owner?'Owner authority; provisioning outside this page':'Not allowed'],['Member support',canStaff(actor,'member:support')?'Policy permits; management UI not connected':'Not allowed']];
   const permissions='<details class="account-disclosure"><summary>Role and permissions</summary><div class="account-permissions">'+privileges.map(([label,value])=>'<div><strong>'+esc(label)+'</strong><small>'+esc(value)+'</small></div>').join('')+'</div></details>';
   const summaryName=self.full_name||'My staff account';
   const initials=self.full_name?self.full_name.trim().split(/\s+/u).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase():'';
   const profileHeader='<div class="account-profile-header"><div class="account-avatar" aria-hidden="true">'+(initials?esc(initials):'<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>')+'</div><div class="account-profile-identity"><h2>'+esc(summaryName)+'</h2>'+(self.designation?'<p>'+esc(self.designation)+'</p>':'')+'</div><span class="status active">Active</span></div>';
   const profileForm='<section class="account-profile">'+profileHeader+'<h3>Professional profile</h3><p class="muted">These details are for internal staff use. They do not change your access role or public author profile.</p>'+(url.searchParams.get('saved')==='1'?'<p class="profile-notice" role="status">Profile saved.</p>':'')+'<form method="post" action="/studio/accounts">'+hidden('action','save-profile')+'<div class="profile-fields"><label>Full name<input name="fullName" maxlength="160" required autocomplete="name" value="'+esc(self.full_name??'')+'"></label><label>Designation <small>(optional)</small><input name="designation" maxlength="120" autocomplete="organization-title" value="'+esc(self.designation??'')+'"></label></div><label for="staff-biography">Professional biography <small>(optional)</small></label><textarea id="staff-biography" name="biography" maxlength="1500" rows="4">'+esc(self.biography??'')+'</textarea><div class="actions"><button type="submit">Save profile</button>'+(self.profile_updated_at?'<small>Last updated '+esc(date(self.profile_updated_at))+' (UTC)</small>':'')+'</div></form></section>';
   const profile='<section><h2>Account information</h2><dl class="account-facts">'+fact('Sign-in email',actor.accessEmail??'Not available in this session')+fact('Access role',self.role.charAt(0).toUpperCase()+self.role.slice(1))+fact('Date joined (UTC)',date(self.created_at))+'</dl><p class="muted">Sign-in email is supplied by the authentication provider and cannot be edited here.</p></section>';
   const technical='<details class="account-disclosure"><summary>Technical account details</summary><dl class="account-facts">'+fact('Authentication provider','Cloudflare Access')+fact('Staff ID',self.id)+'</dl><p class="muted">Staff and member identities are separate. The authenticated email is not stored or used to link accounts.</p></details>';
   const activity='<section><h2>Editorial activity</h2><div class="account-summary">'+metric('Saved revisions',counts.revisions)+metric('Completed reviews',counts.reviews)+metric('Assigned publications',counts.assigned)+'</div><p class="muted">Counts reflect records in this private editorial workspace.</p></section>';
   return layout('Accounts',tabs+profileForm+profile+activity+'<section class="account-additional" aria-label="Additional account details">'+permissions+technical+'</section>',200,{actor,active:'accounts',breadcrumb:'Accounts / My account'});
  }
  if(url.pathname==='/studio'||url.pathname==='/studio/documents'){
   if(req.method!=='GET')problem('Method not allowed',405);
   if(url.pathname==='/studio'){
    const counts=await all(db,'SELECT d.status,COUNT(*) AS n FROM editorial_documents d WHERE '+scope+' GROUP BY d.status',...scopeArgs);
    const total=counts.reduce((n,r)=>n+Number(r.n),0),count=k=>counts.find(r=>r.status===k)?.n??0;
    const summaryRows=total<=deliveryScanLimit?await all(db,'SELECT d.id,d.status,d.current_revision_hash,d.current_review_id,d.generation FROM editorial_documents d WHERE '+scope+' LIMIT ?',...scopeArgs,deliveryScanLimit+1):null;
    const summary=summaryRows?await classifyCollection(db,actor,summaryRows,now):null;
    const verified=summary?Array.from(summary.values()).filter(p=>p.status==='verified').length:'—';
    const stats=[['All publications',total,'/studio/documents'],['Drafts',count('draft'),'/studio/documents?status=draft'],['In review',count('in-review'),'/studio/documents?status=in-review'],['Approved revisions',count('approved'),'/studio/documents?status=approved'],['Published · verified',verified,'/studio/documents?delivery=verified']].map(([label,n,url])=>'<a class="stat" href="'+esc(url)+'"><span>'+esc(label)+'</span><strong>'+esc(n)+'</strong></a>').join('');
    const recent=await all(db,'SELECT d.id,d.title,d.kind,d.status,d.updated_at FROM editorial_documents d WHERE '+scope+' ORDER BY d.updated_at DESC,d.id LIMIT 8',...scopeArgs);
    const publications=await publicationStates(db,actor,recent.map(d=>d.id),now);
    return layout('Dashboard','<div class="heading-row"><p class="muted">Manage private drafts, legal reviews and release preparation.</p>'+createLink+'</div><div class="stats">'+stats+'</div>'+(!summary?'<p class="muted">Verified publication count unavailable for this catalogue size. Narrow the publication search to use delivery filters.</p>':'')+'<section><div class="heading-row"><h2>Recent publications</h2>'+link('/studio/documents','View all publications')+'</div>'+documentRows(recent,publications)+'</section><div class="grid"><section><h2>Editorial workflow</h2><p>Draft → Legal review → Approved revision → Release preparation.</p><p class="muted">Approval and preparation do not deploy content. Publication delivery remains a separate verified operation.</p></section><section><h2>Review queue</h2><p>'+esc(count('in-review'))+' accessible revisions awaiting review.</p>'+link('/studio/documents?status=in-review','Open review queue','button secondary')+'</section></div>',200,{actor,active:'dashboard'});
   }
   const q=(url.searchParams.get('q')??'').trim(),status=url.searchParams.get('status')??'all',kind=url.searchParams.get('kind')??'all',delivery=url.searchParams.get('delivery')??'all',pageRaw=url.searchParams.get('page')??'1';
   if(!['all','verified','earlier','unverified'].includes(delivery)||q.length>150||status!=='all'&&!Object.hasOwn(statusNames,status)||kind!=='all'&&!Object.hasOwn(kindNames,kind)||!/^[1-9][0-9]{0,5}$/.test(pageRaw))problem('Invalid publication filter');
   const page=Number(pageRaw),limit=30,where=scope+" AND (?='' OR instr(lower(d.title),lower(?))>0) AND (?='all' OR d.status=?) AND (?='all' OR d.kind=?)",params=[...scopeArgs,q,q,status,status,kind,kind];
   let total=Number((await first(db,'SELECT COUNT(*) AS n FROM editorial_documents d WHERE '+where,...params))?.n??0),rows,publications,deliveryLimit=false;
   const columns='SELECT d.id,d.title,d.kind,d.status,d.updated_at,d.current_revision_hash,d.current_review_id,d.generation FROM editorial_documents d WHERE '+where+' ORDER BY d.updated_at DESC,d.id';
   if(delivery==='all'){
    rows=await all(db,columns+' LIMIT ? OFFSET ?',...params,limit,(page-1)*limit);
    publications=await classifyCollection(db,actor,rows,now);
   }else{
    const candidates=total<=deliveryScanLimit?await all(db,columns+' LIMIT ?',...params,deliveryScanLimit+1):null;
    const states=candidates?await classifyCollection(db,actor,candidates,now):null;
    if(!states){deliveryLimit=true;total=0;rows=[];publications=new Map()}
    else{const matched=candidates.filter(d=>states.get(d.id)?.status===delivery);total=matched.length;rows=matched.slice((page-1)*limit,page*limit);publications=states}
   }
   const options=(names,selected)=>'<option value="all"'+(selected==='all'?' selected':'')+'>All</option>'+Object.entries(names).map(([v,label])=>'<option value="'+esc(v)+'"'+(selected===v?' selected':'')+'>'+esc(label)+'</option>').join('');
   const filters='<form class="filters" action="/studio/documents" method="get"><label>Search titles<input type="search" name="q" maxlength="150" value="'+esc(q)+'"></label><label>Editorial status<select name="status">'+options(statusNames,status)+'</select></label><label>Publication type<select name="kind">'+options(kindNames,kind)+'</select></label><label>Public delivery<select name="delivery">'+options({verified:'Published · verified',earlier:'Earlier revision verified',unverified:'Not verified'},delivery)+'</select></label><button type="submit">Filter</button></form>';
   const pageLink=n=>'/studio/documents?'+new URLSearchParams({q,status,kind,delivery,page:String(n)}).toString();
   const pager='<div class="actions"><span class="muted">'+esc(total)+' matching publication'+(total===1?'':'s')+' · Page '+esc(page)+'</span>'+(page>1?link(pageLink(page-1),'Previous','button secondary'):'')+(page*limit<total?link(pageLink(page+1),'Next','button secondary'):'')+'</div>';
   return layout('Publications','<div class="heading-row"><p class="muted">Browse documents you are authorised to access. Editorial approval and verified publication are shown separately.</p>'+createLink+'</div><section><h2>Filter publications</h2>'+filters+'<p>'+link('/studio/documents','Clear filters')+'</p></section><section>'+(deliveryLimit?'<p class="warning">Delivery filtering requires at most '+deliveryScanLimit+' matching documents. Narrow the title, type or editorial status filter; no partial results are shown.</p>':pager+documentRows(rows,publications))+'</section>',200,{actor,active:status==='in-review'?'reviews':'documents'});
  }
  if(url.pathname==='/studio/create'&&req.method==='GET'){
   if(!canStaff(actor,'document:create'))problem('Access denied',403);
   const mode=url.searchParams.get('mode')??'structured';
   if(!['structured','source'].includes(mode))problem('Unknown authoring mode');
   if(mode==='source'){
   return layout('New publication','<p class="muted">Create a private draft. No content is distributed by saving.</p><p>'+link('/studio/create','Use structured article editor')+'</p><section><h2>Draft source</h2>'+form('/studio/create','<label>Document kind<select name="kind"><option value="article">Article</option><option value="judgment">Judgment</option><option value="statute">Bare act</option><option value="news">Legal news</option></select></label>'+area('raw','Draft Markdown with YAML front matter, or statutory JSON')+area('issues','Additional verification issues, one per line'),'Create draft')+'</section>',200,{actor,active:'create'});
   }
   const imagePanel=await featuredEditor(db,actor,mediaBucket,null,null,null);
   return layout('New publication','<p class="muted">Create a private article or research draft. Saving never publishes it.</p><p>'+link('/studio/create?mode=source','Advanced source editor — judgments, legal news and bare acts')+'</p><section>'+editorialActions('Create draft')+namedForm('article-edit-form','/studio/create',structuredFields(null,imagePanel)+area('issues','Additional verification issues, one per line'))+(mediaBucket?uploadForm:'')+'</section>',200,{actor,active:'create',client:authoringClient,mediaImages:!!mediaBucket,editorMediaUpload:!!mediaBucket});

  }
  if(url.pathname==='/studio/create'&&req.method==='POST'){
   if(!canStaff(actor,'document:create'))problem('Access denied',403);
   const f=await readForm(req),kind=f.get('kind');
   if(f.has('mode')&&f.get('mode')!=='structured')problem('Unknown authoring mode');
   const structured=f.get('mode')==='structured';
   if(!structured&&f.has('featured-media'))problem('Featured image selection requires the structured editor',422);
   const featuredMedia=structured?await resolveFeatured(db,actor,f,mediaBucket,null):undefined;
   const inline=structured?await inlineGuard(db,actor,mediaBucket,parseInlineDraft(f.get('body')??'')):{sql:'',args:[]};
   const raw=structured?structuredSource(f,{kind,featuredMedia,inlineMedia:inline.binding}):f.get('raw'),draft=await inspectDraft(kind,raw),p=await planFor(kind,f.get('issues')??''),id=uuid();
   if(!structured&&hasInlineDraft(draft))problem('Inline image selection requires the structured editor',422);
   if(!structured&&draft.data.featuredMedia!==undefined)problem('Featured image selection requires the structured editor',422);
   const imageGuard=featuredMedia?" AND EXISTS(SELECT 1 FROM staff_media_current WHERE id=? AND sha256=? AND version=? AND (? IN ('owner','admin') OR approved=1 OR uploaded_by=?))":"";
   const imageArgs=featuredMedia?[featuredMedia.id,featuredMedia.sha256,featuredMedia.version,actor.role,actor.id]:[];
   await mutation(db,actor,"? IN ('owner','admin')"+imageGuard+inline.sql,[actor.role,...imageArgs,...inline.args],[
    statement(db,'INSERT INTO editorial_documents(id,kind,current_revision_hash,created_at,updated_at,title,review_plan_json,review_plan_hash,last_editor_id) VALUES (?,?,?,?,?,?,?,?,?)',id,kind,draft.hash,now,now,draft.data.title,JSON.stringify(p.plan),p.hash,actor.id),
    statement(db,'INSERT INTO editorial_revisions(document_id,sha256,content,author_id,created_at) VALUES (?,?,?,?,?)',id,draft.hash,raw,actor.id,now)
   ],'draft-created',id,draft.hash,now);
   return go(path(id));
  }
  const match=url.pathname.match(/^\/studio\/doc\/([a-z0-9-]{1,80})(?:\/(edit|submit|review|reopen|assign|candidate|contract|featured-image|inline-image|portal-publish|portal-retry|portal-cancel))?$/);
  if(!match)problem('Not found',404);
  const [,id,action]=match,{d,ctx}=await getDoc(db,actor,id),draft=await inspectDraft(d.kind,d.content);
  const plan=JSON.parse(d.review_plan_json);
  if(!Array.isArray(plan)||!plan.length||await hash(JSON.stringify(plan))!==d.review_plan_hash||draft.hash!==d.current_revision_hash)problem('Stored revision or review plan failed integrity check',409);
  const editable=canStaff(actor,'document:edit',ctx),reviewable=canStaff(actor,'document:review',ctx);
  const versionFields=hidden('hash',d.current_revision_hash)+hidden('plan',d.review_plan_hash)+hidden('status',d.status)+hidden('generation',d.generation);
  const portalExpected={revisionHash:d.current_revision_hash,planHash:d.review_plan_hash,reviewId:d.current_review_id,generation:d.generation};
  const portalArgs={staffDb:db,actor,documentId:id,expected:portalExpected,now};
  if(action==='inline-image'){
   if(req.method!=='GET')problem('Method not allowed',405);
   const n=url.searchParams.get('index'),index=Number(n);
   if(url.searchParams.get('revision')!==draft.hash||!Number.isSafeInteger(index)||index<0||String(index)!==n||!draft.inlineRefs[index])problem('Image not found',404);
   if(!await first(db,"SELECT id FROM staff_accounts WHERE id=? AND role=? AND status='active'",actor.id,actor.role))problem('Access denied',403);
   const ref=draft.inlineRefs[index],binding=draft.data.inlineMedia?.find(r=>r.id===ref.id&&r.version===ref.version);
   if(!mediaBucket)problem('Private media storage unavailable',503);
   return await verifiedMediaResponse(mediaBucket,await inlineAsset(db,binding??ref));
  }
  if(action==='featured-image'){
   if(req.method!=='GET')problem('Method not allowed',405);
   if(url.searchParams.get('revision')!==draft.hash||!draft.data.featuredMedia)problem('Image not found',404);
   if(!await first(db,'SELECT id FROM staff_accounts WHERE id=? AND role=? AND status=\'active\'',actor.id,actor.role))problem('Access denied',403);
   const asset=await selectedAsset(db,draft);
   if(!mediaBucket)problem('Private media storage unavailable',503);
   return await verifiedMediaResponse(mediaBucket,asset);
  }
  if(req.method==='GET'&&action==='contract'){
   if(!boss(actor))problem('Administrator required',403);
   const releaseId=url.searchParams.get('release');
   if(!isId(releaseId))problem('Release not found',404);
   const record=await first(db,'SELECT contract_json,contract_sha256 FROM editorial_release_contracts WHERE id=? AND document_id=? AND '+activeSQL,releaseId,id,actor.id,actor.role);
   if(!record)problem('Release not found',404);
   if(await hash(record.contract_json)!==record.contract_sha256)problem('Release manifest integrity failure',409);
   return new Response(record.contract_json,{headers:{'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="rr-release-'+releaseId+'.json"','cache-control':'no-store, private','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow','x-rr-contract-sha256':record.contract_sha256}});
  }
  if(req.method==='GET'&&!action){
   const observed=(await publicationStates(db,actor,[id],now)).get(id);
   const publication=observed&&observed.revision===d.current_revision_hash&&observed.generation===d.generation&&observed.editorialStatus===d.status&&observed.reviewId===d.current_review_id?observed:{status:'unverified'};
   const sourceList=draft.sources.map(s=>'<div class="row"><a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.title)+'</a><br><small>'+esc(s.kind)+' · '+esc(s.pinpoint||'Missing pinpoint')+'</small></div>').join('');
   const inlineAssets=await savedInlineAssets(db,draft);
   const preview=d.kind==='statute'?draft.data.provisions.map(p=>'<h3>'+esc(p.number)+' — '+esc(p.heading)+'</h3>'+ (p.versions??[]).map(v=>'<p class="muted">Recorded from: '+esc(v.effectiveFrom??'Undated')+'</p><pre>'+esc(v.text)+'</pre>').join('')+'<p>'+esc(p.commentary)+'</p>').join(''):renderInlineDraft(draft.body,md,(_,i)=>inlineFigure(inlineAssets[i],id,draft.hash,i));
   const allowed=['overview',...(editable?['edit']:[]),...(reviewable?['review']:[]),...(boss(actor)?['release']:[]),'history',...(boss(actor)?['settings']:[])];
   const view=url.searchParams.get('view')??'overview';
   if(!allowed.includes(view))problem('Publication section unavailable',404);
   const deployments=view==='history'?await publicationHistory(db,actor,id,now,parseHistoryPage(url.searchParams.get('deploymentPage'))):null;
   const structured=canStructure(d.kind,draft),editMode=url.searchParams.get('mode')??(structured?'structured':'source');
   if(view==='edit'&&(!['structured','source'].includes(editMode)||editMode==='structured'&&!structured))problem('Authoring mode unavailable',404);
   const editLink=structured?'<p>'+link(path(id)+'?view=edit&mode='+(editMode==='structured'?'source':'structured'),editMode==='structured'?'Advanced source editor':'Structured article editor')+'</p>':'<p class="muted">This document requires specialised source metadata. Use the advanced source editor.</p>';
   const asset=await selectedAsset(db,draft),figure=featuredFigure(asset,id,draft.hash);
   const imagePanel=view==='edit'&&editable&&editMode==='structured'?await featuredEditor(db,actor,mediaBucket,draft,d,asset):'';
   const inlineEditorData=inlineAssets.map((a,i)=>'<div hidden data-saved-inline="'+esc(a.id+':'+a.version)+'" data-media-title="'+esc(a.title)+'" data-media-caption="'+esc(a.caption)+'" data-media-credit="'+esc(a.credit)+'" data-media-rights="'+esc(a.rights_note)+'"><img data-picker-src="'+esc(inlineImagePath(id,draft.hash,i))+'" alt="'+esc(a.alt_text)+'" width="'+a.width+'" height="'+a.height+'"></div>').join('');
   const inlineNotice=hasInlineDraft(draft)?'<p class="warning">'+(draft.inlineBound?'Inline images require individual legal verification; private preparation requires explicit public approval. Public transfer uses a separate verified release workflow.':'Save this draft again to bind the inline images before legal review.')+'</p>':'';
   const editor=editable?'<section'+(editMode==='structured'?' class="structured-editor-section"':'')+'>'+(editMode==='structured'?editorialActions('Save new revision',d.status==='draft',editLink)+inlineNotice+namedForm('article-edit-form',path(id)+'/edit',versionFields+structuredFields(draft,imagePanel)+inlineEditorData)+(mediaBucket?uploadForm:'')+(d.status==='draft'?namedForm('article-review-form',path(id)+'/submit',versionFields):''):'<h2>Edit saved draft</h2>'+editLink+form(path(id)+'/edit',versionFields+area('raw','Draft source',d.content),'Save new revision')+figure+(asset?'<p class="muted">Featured image changes require the structured editor.</p>':'')+(d.status==='draft'?'<div class="warning">Save any changes before submitting the saved revision for legal review.</div>'+form(path(id)+'/submit',versionFields,'Submit for legal review'):''))+'</section>':'';

   const reviewer=reviewable?'<section><h2>Legal review</h2><p>Review the exact saved version. Approval is not publication.</p>'+form(path(id)+'/review',versionFields+input('reviewerName','Actual reviewer name')+area('summary','Review summary')+'<h3>Verification checklist</h3>'+plan.map((s,i)=>'<div class="review-item">'+verifyBox('check-'+i,s)+area('check-note-'+i,'Evidence and resolution')+'</div>').join('')+(asset?'<h3>Featured image verification</h3>'+verifyBox('featured-confirm','I reviewed the exact featured image, alternative text, attribution, licence and reporting restrictions')+area('featured-note','Featured image verification evidence'):'')+(inlineAssets.length?'<h3>Inline image verification</h3>'+inlineAssets.map((a,i)=>'<div class="review-item"><h4>Inline image '+(i+1)+'</h4>'+inlineFigure(a,id,draft.hash,i)+verifyBox('inline-confirm-'+i,'I verified this exact image, placement, alternative text, caption, credit, licence, privacy and reporting restrictions')+area('inline-note-'+i,'Inline image '+(i+1)+' verification evidence')+'</div>').join(''):'')+'<h3>Source verification</h3>'+draft.sources.map(s=>'<div class="review-item">'+verifyBox('source-'+s.key,'Verified: '+s.title)+area('source-note-'+s.key,'Verification evidence')+'</div>').join('')+verifyBox('solo','Owner self-review acknowledgement (if you authored this revision)')+verifyBox('confirm','I personally completed this legal review')+approvalScopeFields(d.kind,{inline:hasInlineDraft(draft),synthetic:draft.data.slug==='image-test-2'})+'<label>Decision<select name="decision"><option value="blocked">Return for corrections</option><option value="approved">Approve exact revision</option></select></label>','Record review')+'</section>':'';
   const reviewRows=await all(db,'SELECT id,decision,revision_hash,created_at,evidence_json FROM editorial_reviews WHERE document_id=? ORDER BY created_at DESC,id LIMIT 10',id);
   const history='<section><h2>Review history</h2>'+ (reviewRows.map(r=>{const ev=JSON.parse(r.evidence_json);return '<div class="row"><strong>'+esc(r.decision)+'</strong> · <small>'+esc(date(r.created_at))+' UTC · '+esc(ev.releaseScope??'restricted (legacy)')+(r.id===d.current_review_id?' · Current review':'')+'</small><p>'+esc(ev.summary)+'</p>'+shortHash(r.revision_hash)+'</div>'}).join('')||'<p>No reviews.</p>')+'</section>';
   const revisions=await all(db,'SELECT sha256,created_at FROM editorial_revisions WHERE document_id=? ORDER BY created_at DESC LIMIT 20',id);
   const revisionList='<section><h2>Revision history</h2>'+revisions.map(r=>'<div class="row"><small>'+esc(date(r.created_at))+' UTC</small>'+shortHash(r.sha256)+'</div>').join('')+'</section>';
   let releasePanel='',settingsPanel='',releaseHistory='',reserved=null;
   if(boss(actor)){
    const staff=await all(db,"SELECT id,role FROM staff_accounts WHERE status='active' AND role IN ('author','reviewer') ORDER BY id LIMIT 100");
    const assignments=await all(db,'SELECT staff_id,capability FROM editorial_assignments WHERE document_id=? ORDER BY staff_id',id);
    reserved=await first(db,'SELECT content_key,slug,target,public_path FROM editorial_release_identities WHERE document_id=?',id);
    const releases=await all(db,'SELECT id,revision_hash,review_id,generation,contract_sha256,created_at FROM editorial_release_contracts WHERE document_id=? ORDER BY created_at DESC,id LIMIT 10',id);
    releaseHistory=releases.length?'<section><h2>Release contracts</h2><p>Historical preparation records, not deployment authority.</p>'+releases.map(r=>'<div class="row"><a href="'+path(id)+'/contract?release='+esc(r.id)+'">Download private manifest</a><br><small>'+esc(r.review_id===d.current_review_id&&r.revision_hash===d.current_revision_hash&&r.generation===d.generation&&d.status==='approved'?'Current revision binding (revalidation required)':'Historical / stale binding')+' · '+esc(new Date(r.created_at*1000).toISOString())+'</small>'+shortHash(r.contract_sha256,'Contract')+'</div>').join('')+'</section>':'';
    releasePanel=(d.status==='approved'&&d.current_review_id?'<section><h2>Prepare release</h2><p>Reserve a stable identity and bind the release to the exact approved revision. No publication or deployment.</p>'+(reserved?'<p>Reserved: '+esc(reserved.target)+' · '+esc(reserved.slug)+'</p>':'')+(!reserved||reserved.target==='public'?form(path(id)+'/candidate',versionFields+hidden('target','public')+verifyBox('publicCopy','I have verified this copy is intended for public release and contains no confidential or premium-only material'),'Prepare public candidate'):'')+(d.kind!=='statute'&&(!reserved||reserved.target==='premium')?form(path(id)+'/candidate',versionFields+hidden('target','premium')+verifyBox('premiumCopy','I have verified this copy is intended for private premium release only; do not export its body'),'Prepare private premium manifest'):'')+'</section>':'<section><h2>Release preparation</h2><p>A current approved revision is required.</p></section>');
    if(asset)releasePanel='<section><h2>Release preparation</h2><p class="warning">Featured image delivery is not enabled. Public export remains blocked. A private preparation manifest binds the exact approved image and article for local derivative generation.</p>'+(d.status==='approved'&&d.current_review_id&&(!reserved||reserved.target==='public')?form(path(id)+'/candidate',versionFields+hidden('target','public')+hidden('mediaPrep','yes')+verifyBox('publicCopy','I authorize private preparation for public release of this reviewed article and its featured image. Neither contains confidential or premium-only material.'),'Prepare private media manifest'):'')+'</section>';
    settingsPanel='<section><h2>Assignments</h2>'+assignments.map(a=>'<p>'+esc(a.staff_id)+' · '+esc(a.capability)+'</p>').join('')+(staff.length?form(path(id)+'/assign',versionFields+'<label>Staff identity<select name="staffId">'+staff.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.id)+' · '+esc(s.role)+'</option>').join('')+'</select></label><label>Action<select name="operation"><option value="grant">Assign role capability</option><option value="revoke">Remove assignment</option></select></label>','Update assignment'):'<p>No active authors or reviewers provisioned.</p>')+(d.status==='approved'?form(path(id)+'/reopen',versionFields+area('reason','Reason for reopening'),'Reopen approved draft'):'')+'</section>';
   }
   if(boss(actor)&&view==='release'){
    const source=hasInlineDraft(draft)?'inline':asset?'featured':'standard';
    const currentReview=reviewRows.find(r=>r.id===d.current_review_id),scope=currentReview?JSON.parse(currentReview.evidence_json).releaseScope:null;
    const synthetic=['editorial-workflow-test','premium-workflow-test','testing-image-upload','image-test-2'].includes(draft.data.slug)||draft.data.slug.startsWith('rr-test-');
    const publicEligible=!synthetic&&(source!=='inline'||draft.inlineBound)&&d.status==='approved'&&scope==='public-release'&&(!reserved||reserved.target==='public');
    const reviewActive=publicEligible&&!!await first(db,"SELECT r.id FROM editorial_reviews r JOIN staff_accounts a ON a.id=r.reviewer_id WHERE r.id=? AND r.document_id=? AND r.decision='approved' AND r.revision_hash=? AND r.review_plan_hash=? AND a.status='active' AND a.role IN ('owner','admin','reviewer')",d.current_review_id,id,d.current_revision_hash,d.review_plan_hash);
    const prepared=reviewActive?await currentPublicPreparation(db,actor,d,now,source):null;
    const preparationForm=reviewActive?form(path(id)+'/candidate',versionFields+hidden('target','public')+(source==='inline'?hidden('inlinePrep','yes'):source==='featured'?hidden('mediaPrep','yes'):'')+verifyBox('publicCopy','I authorize preparation for public release of this exact reviewed document and any approved images. None contains confidential or premium-only material.'),source==='inline'?'Prepare private inline media manifest':source==='featured'?'Prepare private media manifest':'Prepare public candidate'):'';
    // Public controls never override a prior verified observation. Preserve
    // existing premium-only preparation, with its unchanged server guards.
    const premiumForm=source==='standard'&&d.kind!=='statute'&&!synthetic&&d.status==='approved'&&scope==='premium-release'&&(!reserved||reserved.target==='premium')?'<section><h2>Private premium release</h2>'+form(path(id)+'/candidate',versionFields+hidden('target','premium')+verifyBox('premiumCopy','I have verified this copy is intended for private premium release only; do not export its body'),'Prepare private premium manifest')+'</section>':'';
    releasePanel=publicReleaseControls({id,publication,eligible:reviewActive,prepared,preparationForm,source})+((publication.status==='verified'||publication.status==='earlier')?'':premiumForm);
    if(synthetic)releasePanel='<section><h2>Release preparation</h2><p class="warning">Synthetic content cannot be released.</p></section>';
   }
   let portalPanel='',portalHistory='';
   if(portal&&boss(actor)&&['overview','release','history'].includes(view)&&d.kind==='article'){
    if(view==='history'){
     try{
      const jobs=await portal.history(portalArgs);
      portalHistory='<section><h2>Staging publication history</h2><p class="muted">Recorded staging attempts; not production deployments.</p>'+(jobs.length?jobs.map(j=>'<div class="row"><strong>'+esc(j.state==='verified'?'Staging delivery verified':j.state==='cancelled'?'Cancelled before activation':'Awaiting reconciliation')+'</strong><br><small>'+esc(date(j.created_at))+' UTC</small>'+shortHash(j.payload_sha256,'Public snapshot')+'</div>').join(''):'<p>No portal publication attempts recorded.</p>')+'</section>';
     }catch{portalHistory='<section><h2>Staging publication history</h2><p class="warning">Publication history unavailable.</p></section>'}
    }else{
     let readiness;
     try{readiness=await portal.inspect(portalArgs)}catch{readiness={state:'blocked'}}
     const fields=versionFields+hidden('reviewId',d.current_review_id??'');
     const confirm=(action,label,note,jobId=null)=>form(path(id)+'/'+action,fields+(jobId?hidden('jobId',jobId):'')+verifyBox('confirm',note),label);
     const attention=url.searchParams.get('portal')==='attention'?'<p class="warning">Request not completed. Inspect the recorded state before retrying; an article may already be visible on staging.</p>':'';
     let details='';
     if(readiness.state==='eligible'){
      details='<p>Current public legal approval, content and route checks passed. Media processing and final checks occur during publication.</p><p><strong>Destination:</strong> Staging only, no search indexing.</p>'+(view==='release'?confirm('portal-publish','Publish article to staging','I confirm this exact reviewed article and its images are intended for public staging delivery and contain no confidential or premium-only material.'):link(path(id)+'?view=release','Publication controls','button secondary'));
     }else if(readiness.state==='ready'){
      details='<p class="warning">Publication requires reconciliation. '+(readiness.activated?'Public activation recorded; delivery verification may still be pending.':readiness.cancelled?'Cancellation fence recorded; complete cancellation to release the lock.':'Activation has not been confirmed. Do not assume the article is unpublished.')+' Document changes and involved staff role changes remain locked.</p>'+(view==='release'?(readiness.canRetry?confirm('portal-retry','Resume publication','Resume the same recorded publication job.',readiness.jobId):'')+(readiness.canCancel?confirm('portal-cancel','Cancel before activation','Cancel this job only if public activation has not occurred.',readiness.jobId):''):link(path(id)+'?view=release','Recover publication','button secondary'));
     }else if(['verified','earlier'].includes(readiness.state)){
      details='<p><strong>'+esc(readiness.state==='verified'?'Staging delivery verified':'Earlier revision verified on staging')+'</strong></p><p>Recorded verification: '+esc(date(readiness.finishedAt))+' UTC. This is not a production publication or a live availability guarantee.</p>'+(readiness.path?'<p><a href="https://public-staging.ruleandratio.in'+esc(readiness.path)+'" target="_blank" rel="noopener noreferrer">View staging article</a></p>':'<p class="warning">Current public database binding could not be confirmed.</p>')+'<p>Updates and withdrawal require a separate controlled workflow.</p>';
     }else details='<p class="warning">Not ready for portal publication. Current explicit public approval, supported metadata, a free route, completed migrations and matching staging infrastructure are required. Existing legacy reservations are not eligible.</p>';
     portalPanel='<section class="publication-delivery" data-portal-state="'+esc(readiness.state)+'"><h2>Staging publication</h2>'+attention+details+'</section>';
     if(view==='release'&&!reserved&&readiness.state!=='blocked')releasePanel=portalPanel;
     else if(view==='release')releasePanel=portalPanel+releasePanel;
    }
   }
   const proof='<article class="proof"><h2>'+esc(draft.data.title)+'</h2><p class="muted">'+esc(draft.data.description)+'</p>'+figure+preview+'</article>';
   const authorities='<section><h2>Supporting authorities</h2>'+(sourceList||'<p>No supporting authorities recorded.</p>')+'</section>';
   const metadata='<section><h2>Publication details</h2><dl class="meta-grid"><div><dt>Document kind</dt><dd>'+esc(kindNames[d.kind]??d.kind)+'</dd></div><div><dt>Slug</dt><dd>'+esc(draft.data.slug)+'</dd></div><div><dt>Author</dt><dd>'+esc(draft.data.author??'Not specified')+'</dd></div><div><dt>Jurisdiction</dt><dd>'+esc(draft.data.jurisdiction??'Not specified')+'</dd></div><div><dt>Updated (UTC)</dt><dd>'+esc(date(d.updated_at))+'</dd></div>'+(boss(actor)?'<div><dt>Reserved target</dt><dd>'+esc(reserved?.target??'Not reserved')+'</dd></div>':'')+'</dl>'+shortHash(d.current_revision_hash)+'</section>';
   const actions='<div class="actions">'+(editable?link(path(id)+'?view=edit','Edit content','button'):'')+(reviewable?link(path(id)+'?view=review','Review revision','button'):'')+(boss(actor)&&d.status==='approved'?link(path(id)+'?view=release',publication.status==='verified'?'Publication details':publication.status==='earlier'?'Review publication options':'Prepare release','button')+link(path(id)+'?view=settings','Reopen draft','button secondary'):'')+'</div>';
   const deliveryPanel=publicationPanel(publication,boss(actor));
   const content={overview:actions+'<div class="grid"><div>'+proof+'</div><div>'+portalPanel+deliveryPanel+metadata+authorities+'</div></div>',edit:editMode==='structured'?editor:'<div class="grid"><div>'+editor+'</div><div>'+metadata+authorities+'</div></div>',review:'<div class="grid"><div>'+proof+reviewer+'</div><div>'+metadata+authorities+'</div></div>',release:'<div class="grid"><div>'+deliveryPanel+releasePanel+releaseHistory+'</div><div>'+metadata+'<section><h2>Publication safeguards</h2><p>Preparation creates a private contract, not a live publication. Explicit distribution scope and verification are required before transfer.</p></section></div></div>',history:portalHistory+(deployments?deploymentHistoryPanel(deployments,{id,admin:boss(actor),document:d,latest:publication}):'')+'<div class="grid"><div>'+history+releaseHistory+'</div><div>'+revisionList+'</div></div>',settings:'<div class="grid"><div>'+settingsPanel+'</div><div>'+metadata+'</div></div>'};
   return layout(d.title,'<div class="doc-meta">'+state(d.status)+publicationBadge(publication)+'<span class="muted">'+esc(kindNames[d.kind]??d.kind)+'</span>'+link('/studio/documents','All publications')+'</div>'+documentTabs(id,view,allowed)+'<div class="warning">Private workspace — approval and release preparation do not deploy content.</div>'+content[view],200,{actor,active:'documents',breadcrumb:'Publications / '+(d.title||d.id),client:view==='edit'&&editMode==='structured'?authoringClient:null,mediaImages:!!asset||!!imagePanel||inlineAssets.length>0,editorMediaUpload:!!mediaBucket&&view==='edit'&&editable&&editMode==='structured'});

  }
  if(req.method!=='POST'||!action)problem('Method not allowed',405);
  const f=await readForm(req);
  if(f.get('hash')!==d.current_revision_hash||f.get('plan')!==d.review_plan_hash||f.get('status')!==d.status||f.get('generation')!==String(d.generation))problem('Document changed. Reload.',409);
  if(['portal-publish','portal-retry','portal-cancel'].includes(action)){
   if(!boss(actor))problem('Administrator required',403);
   if(!portal)problem('Portal publishing is disabled',503);
   if(d.kind!=='article'||d.status!=='approved'||!d.current_review_id||f.get('reviewId')!==d.current_review_id||f.get('confirm')!=='yes')problem('Current approval and explicit confirmation required',409);
   const recovery=action!=='portal-publish',jobId=f.get('jobId');
   const allowedFields=['hash','plan','status','generation','reviewId','confirm',...(recovery?['jobId']:[])];
   if([...f.keys()].some(k=>!allowedFields.includes(k))||recovery&&!isId(jobId)||!recovery&&f.has('jobId'))problem('Invalid publication request',400);
   try{
    await portal.execute(action,{...portalArgs,...(recovery?{jobId}:{})});
    return go(path(id)+'?view=release');
   }catch{return go(path(id)+'?view=release&portal=attention')}
  }
  const guard=docGuard(d,actor,action==='review'?'review':'edit');
  if(action==='edit'){
   if(!editable)problem('Access denied',403);
   if(f.has('mode')&&f.get('mode')!=='structured')problem('Unknown authoring mode');
   const structuredEdit=f.get('mode')==='structured';
   if(!structuredEdit&&f.has('featured-media'))problem('Featured image changes require the structured editor',422);
   const featuredMedia=structuredEdit?await resolveFeatured(db,actor,f,mediaBucket,draft):undefined;
   const inline=structuredEdit?await inlineGuard(db,actor,mediaBucket,parseInlineDraft(f.get('body')??''),draft):{sql:'',args:[]};
   const raw=structuredEdit?structuredSource(f,{kind:d.kind,draft,raw:d.content,featuredMedia,inlineMedia:inline.binding}):f.get('raw'),next=await inspectDraft(d.kind,raw);
   if(!structuredEdit&&JSON.stringify(next.data.featuredMedia)!==JSON.stringify(draft.data.featuredMedia))problem('Featured image changes require the structured editor',422);
   if(next.data.slug!==draft.data.slug)problem('Stable slug cannot be changed');
   if(!structuredEdit&&(JSON.stringify(next.inlineRefs)!==JSON.stringify(draft.inlineRefs)||JSON.stringify(next.data.inlineMedia)!==JSON.stringify(draft.data.inlineMedia)))problem('Inline image changes require the structured editor',422);
   if(next.hash===draft.hash)return go(path(id));

   const changedImage=next.data.featuredMedia&&JSON.stringify(next.data.featuredMedia)!==JSON.stringify(draft.data.featuredMedia);
   const imageGuard=changedImage?" AND EXISTS(SELECT 1 FROM staff_media_current WHERE id=? AND sha256=? AND version=? AND (? IN ('owner','admin') OR approved=1 OR uploaded_by=?))":"";
   const imageArgs=changedImage?[next.data.featuredMedia.id,next.data.featuredMedia.sha256,next.data.featuredMedia.version,actor.role,actor.id]:[];
   await mutation(db,actor,guard.sql+imageGuard+inline.sql,[...guard.args,...imageArgs,...inline.args],[
    statement(db,'INSERT INTO editorial_revisions(document_id,sha256,content,author_id,created_at) VALUES (?,?,?,?,?) ON CONFLICT(document_id,sha256) DO NOTHING',id,next.hash,raw,actor.id,now),
    statement(db,"UPDATE editorial_documents SET current_revision_hash=?,title=?,status='draft',updated_at=?,generation=generation+1,last_editor_id=?,current_review_id=NULL WHERE id=?",next.hash,next.data.title,now,actor.id,id)
   ],'draft-edited',id,next.hash,now);
  }else if(action==='submit'){
   if(!editable||d.status!=='draft')problem('Access denied',403);
   await savedInlineAssets(db,draft,{bucket:mediaBucket,verify:true});
   if(draft.data.featuredMedia){if(!mediaBucket)problem('Private media storage unavailable',503);await verifiedMediaResponse(mediaBucket,await selectedAsset(db,draft))}
   await mutation(db,actor,guard.sql,guard.args,[statement(db,"UPDATE editorial_documents SET status='in-review',updated_at=?,generation=generation+1,current_review_id=NULL WHERE id=?",now,id)],'submitted-for-review',id,draft.hash,now);
  }else if(action==='review'){
   if(!reviewable)problem('Access denied',403);
   const decision=f.get('decision'),summary=f.get('summary'),reviewerName=f.get('reviewerName');
   if(!['approved','blocked'].includes(decision)||!clean(summary,4000)||!clean(reviewerName,200)||f.get('confirm')!=='yes')problem('Explicit named review and summary required',422);
   const self=d.author_id===actor.id||d.last_editor_id===actor.id;
   if(decision==='approved'&&self&&(actor.role!=='owner'||f.get('solo')!=='yes'))problem('Independent review required, except explicitly acknowledged owner self-review',422);
   // Accept old open review forms only when no new scope field is supplied.
   const legacyFields=['publicReleaseApproved','premiumReleaseApproved'],legacy=legacyFields.some(k=>f.has(k)),scope=f.get('releaseScope');
   if(f.has('releaseScope')&&(legacy||!['restricted','public-release','premium-release'].includes(scope))||legacyFields.some(k=>f.has(k)&&f.get(k)!=='yes')||f.has('publicReleaseApproved')&&f.has('premiumReleaseApproved'))problem('Choose one supported publication approval scope',422);
   const publicScope=scope==='public-release'||f.get('publicReleaseApproved')==='yes',premiumScope=scope==='premium-release'||f.get('premiumReleaseApproved')==='yes';
   if(decision==='approved'&&((hasInlineDraft(draft)&&premiumScope)||(draft.data.slug==='image-test-2'&&(publicScope||premiumScope))))problem('Inline premium approval and distribution approval of the synthetic image test are prohibited',422);
   if(premiumScope&&d.kind==='statute')problem('Premium publication approval is not supported for statutes',422);
   const evidence={reviewerName,summary,selfReview:self,releaseScope:decision==='approved'?(publicScope?'public-release':premiumScope?'premium-release':'restricted'):'restricted',...(decision==='approved'?validateEvidence(draft,plan,f):{checks:[],sources:[]})};
   if(decision==='approved'&&draft.data.featuredMedia){
    if(f.get('featured-confirm')!=='yes'||!clean(f.get('featured-note'),4000))problem('Explicit featured image verification and evidence required',422);
    if(!mediaBucket)problem('Private media storage unavailable',503);
    await verifiedMediaResponse(mediaBucket,await selectedAsset(db,draft));
    evidence.featuredMedia={...draft.data.featuredMedia,note:f.get('featured-note')};
   }
   if(decision==='approved'&&draft.inlineRefs.length)evidence.inlineMedia=inlineEvidence(await savedInlineAssets(db,draft,{bucket:mediaBucket,verify:true}),f);
   const reviewId=uuid();
   await mutation(db,actor,guard.sql,guard.args,[
    statement(db,'INSERT INTO editorial_reviews(id,document_id,revision_hash,reviewer_id,decision,evidence_json,review_plan_hash,created_at) VALUES (?,?,?,?,?,?,?,?)',reviewId,id,draft.hash,actor.id,decision,JSON.stringify(evidence),d.review_plan_hash,now),
    statement(db,'UPDATE editorial_documents SET status=?,updated_at=?,generation=generation+1,current_review_id=? WHERE id=?',decision==='approved'?'approved':'draft',now,decision==='approved'?reviewId:null,id)
   ],'review-'+decision,id,draft.hash,now);
  }else if(action==='candidate'){
   const target=f.get('target');
   if(draft.data.slug==='image-test-2')problem('Synthetic image test cannot be released',422);
   if(!boss(actor)||d.status!=='approved'||!d.current_review_id||!['public','premium'].includes(target)||(target==='public'?(f.get('publicCopy')!=='yes'||f.has('premiumCopy')):(f.get('premiumCopy')!=='yes'||f.has('publicCopy'))))problem('Administrator, current approval and explicit release-target confirmation required',403);
   const r=await first(db,"SELECT r.*,a.status AS reviewer_status,a.role AS reviewer_role FROM editorial_reviews r JOIN staff_accounts a ON a.id=r.reviewer_id WHERE r.id=? AND r.document_id=?",d.current_review_id,id);
   if(!r||r.decision!=='approved'||r.revision_hash!==draft.hash||r.review_plan_hash!==d.review_plan_hash||r.reviewer_status!=='active'||!['owner','admin','reviewer'].includes(r.reviewer_role))problem('Current review is unavailable or no longer valid',422);
   const ev=JSON.parse(r.evidence_json);
   if(!clean(ev.reviewerName,200)||!clean(ev.summary,4000)||!Array.isArray(ev.checks)||ev.checks.length!==plan.length||plan.some((label,i)=>ev.checks[i]?.label!==label||!clean(ev.checks[i]?.note,4000))||!Array.isArray(ev.sources)||ev.sources.length!==draft.sources.length||draft.sources.some(source=>!ev.sources.some(e=>e.key===source.key&&clean(e.note,4000))))problem('Review evidence is incomplete',422);
   if(!draft.sources.some(source=>source.kind==='primary')||draft.sources.some(source=>source.kind==='primary'&&!source.pinpoint))problem('Primary sources and pinpoints required',422);
   const inlinePrep=f.has('inlinePrep'),mediaPrep=f.has('mediaPrep'),privatePrep=inlinePrep||mediaPrep;
   if(inlinePrep&&(f.get('inlinePrep')!=='yes'||target!=='public'||mediaPrep||!draft.inlineRefs.length))problem('Explicit inline public preparation required',422);
   if(!inlinePrep)blockInlineRelease(draft);
   if(mediaPrep&&(f.get('mediaPrep')!=='yes'||target!=='public'||!draft.data.featuredMedia))problem('Explicit featured public preparation required',422);
   const identity=inlinePrep?inlinePreparationIdentity(d,draft):mediaPrep?mediaPreparationIdentity(d,draft):releaseIdentity(d,draft,target);
   if(inlinePrep&&ev.releaseScope!=='public-release')problem('Explicit public approval required',422);
   const releaseAsset=(mediaPrep||inlinePrep&&draft.data.featuredMedia)?await selectedAsset(db,draft):null;
   const releaseAssets=inlinePrep?[...new Map((await savedInlineAssets(db,draft,{bucket:mediaBucket,verify:true})).map(a=>[a.id+':'+a.version,a])).values()]:[];
   if(releaseAsset){if(!mediaBucket)problem('Private media storage unavailable',503);await verifiedMediaResponse(mediaBucket,releaseAsset)}
   if(inlinePrep&&releaseAsset&&!releaseAssets.some(a=>a.id===releaseAsset.id&&a.version===releaseAsset.version))releaseAssets.push(releaseAsset);
   if(!canStaff(actor,'publication:request',{document:{id:d.id,status:d.status,currentRevisionHash:d.current_revision_hash},currentReviewPlanHash:d.review_plan_hash,review:{decision:r.decision,documentId:r.document_id,revisionHash:r.revision_hash,reviewPlanHash:r.review_plan_hash},reviewStillValid:true}))problem('Release approval invalid',403);
   if(r.created_at>now)problem('Invalid review date',422);
   let content=null,filename=null,candidateHash=null;
   if(target==='public'&&!privatePrep){
    content=publicCandidate(d,draft,r,ev,now);
    filename=identity.slug+(d.kind==='statute'?'.json':'.md');
    candidateHash=await hash(content);
   }
   const releaseId=uuid(),evidenceHash=await hash(r.evidence_json);
   const contract=inlinePrep?inlinePreparationContract({releaseId,identity,document:d,draft,review:r,evidence:ev,evidenceHash,assets:releaseAssets,actorId:actor.id,now}):mediaPrep?mediaPreparationContract({releaseId,identity,document:d,draft,review:r,evidence:ev,evidenceHash,asset:releaseAsset,actorId:actor.id,now}):releaseContract({releaseId,identity,document:d,draft,review:r,evidenceHash,candidateHash,actorId:actor.id,now});
   const manifest=JSON.stringify(contract),manifestHash=await hash(manifest);
   // No overwrite or target switching. Transactional constraints protect against concurrent reservations.
   const reservation=await first(db,'SELECT content_key,slug,target,public_path FROM editorial_release_identities WHERE document_id=?',id);
   if(reservation&&(reservation.content_key!==identity.contentKey||reservation.slug!==identity.slug||reservation.target!==target||reservation.public_path!==identity.publicPath))problem('Reserved release identity differs. Identity changes require a separate controlled process.',409);
   const guardReview=guard.sql+" AND EXISTS(SELECT 1 FROM editorial_documents x JOIN editorial_reviews r ON r.id=x.current_review_id JOIN staff_accounts a ON a.id=r.reviewer_id WHERE x.id=? AND r.id=? AND r.document_id=x.id AND r.decision='approved' AND r.revision_hash=x.current_revision_hash AND r.review_plan_hash=x.review_plan_hash AND r.evidence_json=? AND r.created_at=? AND a.status='active' AND a.role IN ('owner','admin','reviewer'))";
   const writes=[statement(db,'INSERT INTO editorial_release_identities(document_id,content_key,slug,target,public_path) VALUES (?,?,?,?,?) ON CONFLICT(document_id) DO NOTHING',id,identity.contentKey,identity.slug,target,identity.publicPath),
    statement(db,'INSERT INTO editorial_release_contracts(id,document_id,revision_hash,review_id,generation,requested_by,created_at,contract_json,contract_sha256) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM editorial_release_identities WHERE document_id=? AND content_key=? AND slug=? AND target=? AND public_path IS ?)',releaseId,id,draft.hash,r.id,d.generation,actor.id,now,manifest,manifestHash,id,identity.contentKey,identity.slug,target,identity.publicPath),
    statement(db,'INSERT INTO studio_mutation_guards(id,allowed) VALUES (?,CASE WHEN EXISTS(SELECT 1 FROM editorial_release_contracts WHERE id=?) THEN 1 ELSE 0 END)',releaseId,releaseId),
    statement(db,'DELETE FROM studio_mutation_guards WHERE id=?',releaseId)];
   const assetGuard=inlinePrep?releaseAssets.map(()=> ' AND EXISTS(SELECT 1 FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id WHERE a.id=? AND a.sha256=? AND m.version=?)').join(''):'';
   const assetArgs=inlinePrep?releaseAssets.flatMap(a=>[a.id,a.sha256,a.version]):[];
   await mutation(db,actor,guardReview+assetGuard,[...guard.args,id,r.id,r.evidence_json,r.created_at,...assetArgs],writes,inlinePrep?'inline-media-release-prepared':mediaPrep?'media-release-prepared':'release-prepared',id,draft.hash,now,{releaseId,target,manifestHash,candidateHash,reviewId:r.id,filename});
   return new Response(target==='public'&&!privatePrep?content:manifest,{status:200,headers:{'content-type':target==='public'&&!privatePrep?'application/octet-stream':'application/json; charset=utf-8','content-disposition':'attachment; filename="'+(filename??'rr-release-'+releaseId+'.json')+'"','cache-control':'no-store, private','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow','x-rr-release-id':releaseId,'x-rr-contract-sha256':manifestHash,...(candidateHash?{'x-rr-candidate-sha256':candidateHash}:{})}});

  }else if(action==='reopen'){
   if(!boss(actor)||d.status!=='approved'||!clean(f.get('reason'),4000))problem('Administrator and reason required',403);
   await mutation(db,actor,guard.sql,guard.args,[statement(db,"UPDATE editorial_documents SET status='draft',updated_at=?,generation=generation+1,current_review_id=NULL WHERE id=?",now,id)],'approval-reopened',id,draft.hash,now,{reason:f.get('reason')});
  }else if(action==='assign'){
   if(!boss(actor)||!isId(f.get('staffId'))||!['grant','revoke'].includes(f.get('operation')))problem('Invalid assignment',403);
   const target=await first(db,'SELECT id,role,status FROM staff_accounts WHERE id=?',f.get('staffId'));
   if(!target||target.status!=='active'||!['author','reviewer'].includes(target.role))problem('Select active author or reviewer',422);
   const cap=target.role==='author'?'edit':'review',grant=f.get('operation')==='grant';
   await mutation(db,actor,guard.sql+" AND EXISTS(SELECT 1 FROM staff_accounts WHERE id=? AND status='active' AND role=?)",[...guard.args,target.id,target.role],[grant?statement(db,'INSERT INTO editorial_assignments(document_id,staff_id,capability) VALUES (?,?,?) ON CONFLICT DO NOTHING',id,target.id,cap):statement(db,'DELETE FROM editorial_assignments WHERE document_id=? AND staff_id=? AND capability=?',id,target.id,cap),statement(db,'UPDATE editorial_documents SET generation=generation+1,updated_at=? WHERE id=?',now,id)],grant?'assignment-granted':'assignment-revoked',id,draft.hash,now,{staffId:target.id,capability:cap});
  }else problem('Not found',404);
  return go(path(id));
 }catch(e){return layout('Request not completed','<p>'+esc(e.status?e.message:'The workspace could not complete the request.')+'</p><a href="/studio">Return to queue</a>',e.status??503)}
}
