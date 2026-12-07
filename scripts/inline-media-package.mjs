import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stringify} from 'yaml';
import {git,ensure,verifyOrigin,bytes,sha} from './public-release-bridge.mjs';
import {parseInlinePreparation,manifestRefs,verifyLiveInlineMedia} from './inline-media-preparation.mjs';
import {regenerateLiveMedia} from './media-release-preparation.mjs';
import {privateParent,child,verifyPackage,isTestSlug} from './media-release-package.mjs';
import {parseInlineDraft,validateInlineBinding} from '../studio/inline-draft.mjs';
import {VARIANTS,assertSanitizedWebp} from './media-derivatives.mjs';

const hash=/^[a-f0-9]{64}$/;
const allowed=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
const keys=['title','description','slug','type','areas','jurisdiction','author','authorType','modifiedAt','seo','sources','statuteRefs','draft','featuredMedia','inlineMedia'];
const day=s=>new Date(s*1000).toISOString().slice(0,10);
const key=a=>a.id+':'+a.version;
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const publicVariant=v=>({src:'/media/'+v.file,sha256:v.sha256,width:v.width,height:v.height});
const metadata=a=>({alt:a.alt,caption:a.caption,credit:a.credit});

// The input must come from verifyLiveInlineMedia. Each immutable original ID is
// downloaded and decoded once, even if several reviewed metadata versions use it.
export async function generateInlineMedia(checked,generate){
 const m=checked.manifest,refs=manifestRefs(m);
 ensure(typeof generate==='function'&&Array.isArray(checked.assets)&&checked.assets.length===refs.length,'Expected verified registry inventory');
 const originals=new Map(),variants=new Map(),outputs=new Map();
 for(const ref of refs){
  const matches=checked.assets.filter(a=>key(a)===key(ref));
  ensure(matches.length===1,'Expected exact registry version');
  const a=matches[0];
  ensure(['id','sha256','mime','bytes','width','height'].every(k=>a[k]===ref[k]),'Registry binding differs from reviewed source');
  let generated=originals.get(a.id);
  if(!generated){generated=await generate(a);originals.set(a.id,generated)}
  ensure(['id','sha256','mime','bytes','width','height'].every(k=>generated.manifest.source[k]===a[k]),'Regenerated source binding differs');
  ensure(generated.outputs.length===2,'Expected two sanitized derivatives');
  const selected={};
  for(const [i,spec] of VARIANTS.entries()){
   const {descriptor:v,data}=generated.outputs[i];
   ensure(v.variant===spec.name&&Buffer.isBuffer(data)&&data.length===v.bytes&&data.length>0&&data.length<=spec.maxBytes&&v.sha256===sha(data)&&v.file===spec.name+'-'+v.sha256+'.webp'&&v.mime==='image/webp'&&Number.isSafeInteger(v.width)&&Number.isSafeInteger(v.height)&&v.width>=1&&v.height>=1&&v.width<=spec.edge&&v.height<=spec.edge,'Invalid regenerated derivative');
   assertSanitizedWebp(data);
   ensure(JSON.stringify(v)===JSON.stringify(generated.manifest.variants[i]),'Derivative manifest differs');
   selected[spec.name]=v;
   // Inline placements use the full-size WebP; only an actual hero needs a thumbnail.
   if(spec.name==='thumbnail'&&(!m.featured||key(ref)!==key(m.featured)))continue;
   const prior=outputs.get(v.file);
   ensure(!prior||prior.data.equals(data)&&JSON.stringify(prior.descriptor)===JSON.stringify(v),'Conflicting derivative bytes or metadata');
   outputs.set(v.file,{descriptor:v,data});
  }
  variants.set(key(ref),selected);
 }
 return {variants,outputs:[...outputs.values()].sort((a,b)=>a.descriptor.file.localeCompare(b.descriptor.file))};
}

export function proposedInlineArticle(checked,generated){
 const {manifest:m,draft,review,evidence}=checked,d=draft.data;
 ensure(typeof m.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(m.slug)&&!isTestSlug(m.slug)&&m.target==='public'&&m.destination==='src/content/articles/'+m.slug+'.md','Expected a non-synthetic public article identity');
 ensure(allowed(d,keys)&&d.slug===m.slug&&d.draft===true,'Unexpected article metadata');
 ensure(d.sources?.every(s=>allowed(s,['title','url','kind','pinpoint'])),'Unexpected source metadata');
 ensure(d.seo===undefined||allowed(d.seo,['title','description','focusKeyword','socialTitle','socialDescription','noindex']),'Unexpected SEO metadata');
 ensure(d.statuteRefs===undefined||Array.isArray(d.statuteRefs)&&d.statuteRefs.every(s=>allowed(s,['act','provision'])),'Unexpected statute reference metadata');
 ensure(!/rr-public-inline:/i.test(draft.body),'Reserved public marker in private revision');
 const refs=parseInlineDraft(draft.body);
 ensure(validateInlineBinding(refs,d.inlineMedia)&&refs.length===m.placements.length&&refs.every((r,i)=>m.placements[i].occurrence===i+1&&key(m.placements[i].image)===r.key&&d.inlineMedia.find(a=>key(a)===r.key)?.sha256===m.placements[i].image.sha256),'Inline placement binding differs');
 ensure(Boolean(m.featured)===Boolean(d.featuredMedia)&&(!m.featured||key(m.featured)===d.featuredMedia.id+':'+(d.featuredMedia.version??1)&&m.featured.sha256===d.featuredMedia.sha256),'Featured binding differs');
 const data=Object.fromEntries(Object.entries(d).filter(([k])=>!['draft','featuredMedia','inlineMedia'].includes(k)));
 data.draft=false;data.reviewer=evidence.reviewerName;data.reviewedAt=day(review.created_at);data.publishedAt=day(m.preparedAt);
 if(m.featured){
  const v=generated.variants.get(key(m.featured));
  ensure(v?.featured&&v?.thumbnail,'Missing featured derivatives');
  data.featuredImage={featured:publicVariant(v.featured),thumbnail:publicVariant(v.thumbnail),...metadata(m.featured)};
 }
 data.inlineImages=m.placements.map(({image})=>{
  const v=generated.variants.get(key(image));
  ensure(v?.featured,'Missing inline derivative');
  return {image:publicVariant(v.featured),...metadata(image)};
 });
 let index=0;
 const body=draft.body.replace(/^\[\[rr-inline-image:([^\]]+)\]\](?=\r?$)/gm,(_,ref)=>{
  ensure(ref===refs[index]?.key,'Inline replacement order differs');
  return '[[rr-public-inline:'+(++index)+']]';
 });
 ensure(index===refs.length&&!/rr-inline-image:/i.test(body),'Private markers cannot be exported');
 const article='---\n'+stringify(data)+'---\n'+body;
 ensure(!/rr-inline-image:/i.test(article),'Private marker cannot be exported in article metadata');
 return Buffer.from(article,'utf8');
}

export function makeInlinePackage(raw,checked,generated){
 const m=parseInlinePreparation(raw);
 ensure(JSON.stringify(m)===JSON.stringify(checked.manifest),'Verified manifest differs');
 const article=proposedInlineArticle(checked,generated);
 const files=[{name:'article.md',destination:m.destination,data:article},...generated.outputs.map(({descriptor:v,data})=>({name:v.file,destination:'public/media/'+v.file,data}))];
 ensure(files.length>=2&&files.length<=11&&new Set(files.map(f=>f.name)).size===files.length,'Invalid unique artifact inventory');
 const receipt={schema:'rr.inline-media-release-package.v1',state:'private-not-authorized-for-transfer',releaseId:m.releaseId,preparationSha256:sha(raw),revisionSha256:m.revisionSha256,reviewId:m.reviewId,testOnly:false,artifacts:files.map(f=>({name:f.name,destination:f.destination,sha256:sha(f.data),bytes:f.data.length}))};
 const receiptBytes=json(receipt);
 return {files,receipt,receiptBytes,packageSha256:sha(receiptBytes)};
}

export async function regenerateInlinePackage(root,raw){
 const checked=await verifyLiveInlineMedia(root,raw);
 const generated=await generateInlineMedia(checked,asset=>regenerateLiveMedia(root,{manifest:{image:asset},asset}));
 await verifyLiveInlineMedia(root,raw);
 return makeInlinePackage(raw,checked,generated);
}

// Shared private package preparation for the standalone and guided CLIs.
export async function preparePrivateInlinePackage(root,raw){
 verifyOrigin(root);
 const m=parseInlinePreparation(raw),parent=privateParent(root,'inline-media-packages');
 const p=await regenerateInlinePackage(root,raw);
 const output=mkdtempSync(join(parent,m.releaseId+'-'));
 try{
  for(const f of p.files)writeFileSync(join(output,f.name),f.data,{flag:'wx',mode:0o600});
  writeFileSync(join(output,'package.json'),p.receiptBytes,{flag:'wx',mode:0o600});
  await verifyLiveInlineMedia(root,raw);verifyPackage(output,p);
  return {directory:output,packageSha256:p.packageSha256,artifacts:p.receipt.artifacts};
 }catch(e){rmSync(output,{recursive:true,force:true});throw e}
}

async function main(){
 const [manifestPath,mode,input,confirmation,...extra]=process.argv.slice(2);
 ensure(manifestPath&&!extra.length&&(mode==='--prepare-private'&&input===undefined&&confirmation===undefined||mode==='--confirm-private'&&input&&hash.test(confirmation??'')),'Usage: npm run media:inline-package -- <manifest.json> --prepare-private OR <manifest.json> --confirm-private <package directory> <package SHA-256>');
 const root=resolve(git(process.cwd(),['rev-parse','--show-toplevel']));verifyOrigin(root);
 const raw=bytes(resolve(manifestPath)),m=parseInlinePreparation(raw);
 console.log('Revalidating current approval and regenerating private image derivatives...');
 if(mode==='--confirm-private'){
  const existing=child(privateParent(root,'inline-media-packages'),input,m.releaseId);
  const p=await regenerateInlinePackage(root,raw);
  verifyPackage(existing,p);
  ensure(p.packageSha256===confirmation,'Confirmation hash differs from exact verified package');
  await verifyLiveInlineMedia(root,raw);verifyPackage(existing,p);
  console.log('Exact private inline package confirmation:',p.packageSha256);
 }else{
  const prepared=await preparePrivateInlinePackage(root,raw);
  console.log('Verified private inline package:',prepared.directory);
  for(const f of prepared.artifacts)console.log(f.name+' · '+f.bytes+' bytes · SHA-256 '+f.sha256);
  console.log('Package SHA-256:',prepared.packageSha256);
 }
 console.log('Local preparation only. No public transfer, Git write, R2 write or publication authorized.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Private inline package failed:',e.message);process.exitCode=1});
