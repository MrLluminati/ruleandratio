import {lstatSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stringify} from 'yaml';
import {git,ensure,verifyOrigin,bytes,sha} from './public-release-bridge.mjs';
import {parseMediaPreparation,verifyLiveMedia,regenerateLiveMedia} from './media-release-preparation.mjs';

const json=b=>Buffer.from(JSON.stringify(b,null,2)+'\n');
const hashPattern=/^[a-f0-9]{64}$/;
const allowed=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
export const isTestSlug=slug=>['editorial-workflow-test','premium-workflow-test','testing-image-upload','image-test-2'].includes(slug)||slug.startsWith('rr-test-');
const publicKeys=['title','description','slug','type','areas','jurisdiction','author','authorType','modifiedAt','seo','sources','statuteRefs','draft','featuredMedia'];
const date=seconds=>new Date(seconds*1000).toISOString().slice(0,10);

// Proposed delivery format only. No public schema/rendering or transfer is enabled here.
export function proposedArticle(checked,variants){
 const {manifest:m,draft,review,evidence}=checked;
 ensure(!/rr-inline-image:/i.test(draft.body),'Private inline image marker cannot be packaged');
 ensure(allowed(draft.data,publicKeys),'Unexpected article metadata; review a corrected draft before packaging');
 const d=draft.data;
 ensure(d.sources?.every(s=>allowed(s,['title','url','kind','pinpoint'])),'Unexpected source metadata');
 ensure(d.seo===undefined||allowed(d.seo,['title','description','focusKeyword','socialTitle','socialDescription','noindex']),'Unexpected SEO metadata');
 ensure(d.statuteRefs===undefined||Array.isArray(d.statuteRefs)&&d.statuteRefs.every(s=>allowed(s,['act','provision'])),'Unexpected statute reference metadata');
 const data=Object.fromEntries(Object.entries(d).filter(([k])=>!['draft','featuredMedia'].includes(k)));
 const publicVariant=v=>({src:'/media/'+v.file,sha256:v.sha256,width:v.width,height:v.height});
 const [featured,thumbnail]=variants;
 ensure(featured?.variant==='featured'&&thumbnail?.variant==='thumbnail'&&variants.length===2,'Expected two verified image variants');
 data.draft=false;data.reviewer=evidence.reviewerName;data.reviewedAt=date(review.created_at);data.publishedAt=date(m.preparedAt);
 data.featuredImage={featured:publicVariant(featured),thumbnail:publicVariant(thumbnail),alt:m.image.alt,caption:m.image.caption,credit:m.image.credit};
 return Buffer.from('---\n'+stringify(data)+'---\n'+draft.body,'utf8');
}
export function expectedBundle(raw,checked,generated){
 const m=checked.manifest;
 return json({schema:'rr.media-release-bundle.v1',state:'private-not-authorized-for-transfer',releaseId:m.releaseId,preparationSha256:sha(raw),revisionSha256:m.revisionSha256,reviewId:m.reviewId,metadataVersion:m.image.version,derivatives:generated.manifest});
}
function readExact(dir,name,max){
 ensure(name===basename(name)&&!name.includes('\\')&&name!=='.'&&name!=='..','Unexpected artifact name');
 const file=join(dir,name),st=lstatSync(file);
 ensure(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=max,'Expected bounded regular private artifact: '+name);
 return readFileSync(file);
}
function exactEntries(dir,names){
 ensure(JSON.stringify(readdirSync(dir).sort())===JSON.stringify([...names].sort()),'Unexpected or missing files in private directory');
}
export function verifyBundle(dir,raw,checked,generated){
 const items=generated.outputs;
 exactEntries(dir,['receipt.json',...items.map(x=>x.descriptor.file)]);
 ensure(readExact(dir,'receipt.json',1000000).equals(expectedBundle(raw,checked,generated)),'Bundle receipt differs from freshly regenerated evidence');
 for(const {descriptor,data} of items)ensure(readExact(dir,descriptor.file,descriptor.bytes).equals(data),'Derivative differs from freshly regenerated original: '+descriptor.variant);
}
export function makePackage(raw,checked,generated){
 const m=checked.manifest,article=proposedArticle(checked,generated.manifest.variants);
 const files=[{name:'article.md',destination:m.destination,data:article},...generated.outputs.map(x=>({name:x.descriptor.file,destination:'public/media/'+x.descriptor.file,data:x.data}))];
 const receipt={schema:'rr.media-release-package.v1',state:'private-not-authorized-for-transfer',releaseId:m.releaseId,preparationSha256:sha(raw),revisionSha256:m.revisionSha256,reviewId:m.reviewId,testOnly:isTestSlug(m.slug),artifacts:files.map(f=>({name:f.name,destination:f.destination,sha256:sha(f.data),bytes:f.data.length}))};
 const receiptBytes=json(receipt);
 return {files,receipt,receiptBytes,packageSha256:sha(receiptBytes)};
}
export function verifyPackage(dir,p){
 exactEntries(dir,['package.json',...p.files.map(x=>x.name)]);
 ensure(readExact(dir,'package.json',1000000).equals(p.receiptBytes),'Package receipt differs from current verified package');
 for(const f of p.files)ensure(readExact(dir,f.name,f.data.length).equals(f.data),'Package artifact differs: '+f.name);
}
function realDir(dir,create=false){
 if(create&&!existsSync(dir))mkdirSync(dir,{mode:0o700});
 const st=lstatSync(dir);ensure(st.isDirectory()&&!st.isSymbolicLink(),'Expected real private directory');
 return dir;
}
export function privateParent(root,folder){
 const parent=realDir(join(realDir(join(root,'.rr-editorial'),true),folder),true);
 git(root,['check-ignore','--','.rr-editorial/'+folder+'/probe']);
 return parent;
}
export function child(parent,path,id){
 const dir=resolve(path);
 ensure(dirname(dir)===parent&&basename(dir).startsWith(id+'-'),'Expected a matching release directory directly under '+parent);
 return realDir(dir);
}
async function main(){
 const [manifestPath,inputPath,mode,confirmation,...extra]=process.argv.slice(2);
 ensure(manifestPath&&inputPath&&!extra.length&&(mode==='--prepare-private'&&confirmation===undefined||mode==='--confirm-private'&&hashPattern.test(confirmation??'')),'Usage: npm run media:package -- <manifest.json> <bundle or package directory> --prepare-private OR --confirm-private <package SHA-256>');
 const root=resolve(git(process.cwd(),['rev-parse','--show-toplevel']));verifyOrigin(root);
 const raw=bytes(resolve(manifestPath)),m=parseMediaPreparation(raw);
 const input=child(privateParent(root,mode==='--prepare-private'?'media-releases':'media-packages'),inputPath,m.releaseId);
 console.log('Verifying current approval and regenerating private derivatives...');
 const checked=await verifyLiveMedia(root,raw),generated=await regenerateLiveMedia(root,checked);
 const p=makePackage(raw,checked,generated);
 if(mode==='--confirm-private'){
  verifyPackage(input,p);
  ensure(confirmation===p.packageSha256,'Confirmation hash differs from exact verified package');
  await verifyLiveMedia(root,raw);
  verifyPackage(input,p);
  console.log('Exact private package confirmation recorded in this command output:',p.packageSha256);
  console.log('Local confirmation only; not a public release token or authorization.');
 }else{
  verifyBundle(input,raw,checked,generated);
  const parent=privateParent(root,'media-packages'),output=mkdtempSync(join(parent,m.releaseId+'-'));
  try{
   for(const f of p.files)writeFileSync(join(output,f.name),f.data,{flag:'wx',mode:0o600});
   writeFileSync(join(output,'package.json'),p.receiptBytes,{flag:'wx',mode:0o600});
   await verifyLiveMedia(root,raw);
   verifyPackage(output,p);
   console.log('Verified private package:',output);
   for(const f of p.receipt.artifacts)console.log(f.name+' · '+f.bytes+' bytes · SHA-256 '+f.sha256);
   console.log('Package SHA-256:',p.packageSha256);
   console.log('Inspect article.md and both WebP files locally before explicitly confirming the exact package hash.');
  }catch(e){rmSync(output,{recursive:true,force:true});throw e}
 }
 if(p.receipt.testOnly)console.log('Synthetic test content: public transfer prohibited.');
 console.log('No public transfer authorized; no R2 writes or Git changes performed.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Private media package failed:',e.message);process.exitCode=1});
