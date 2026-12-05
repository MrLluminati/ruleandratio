import {lstatSync,readdirSync,readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseDocument} from 'yaml';
import sharp from 'sharp';
import {assertSanitizedWebp,VARIANTS,digest} from './media-derivatives.mjs';
import {isTestSlug} from './media-release-package.mjs';
import {git} from './public-release-bridge.mjs';
import {publicInlineImages,validatePublicInline} from '../src/lib/public-inline-images.mjs';
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const text=(s,max,optional=false)=>typeof s==='string'&&s.length<=max&&(optional||s.trim().length>0)&&!/[\u0000-\u001f\u007f]/u.test(s);
const hash=/^[a-f0-9]{64}$/;
function variantReference(v,spec){
 ensure(exact(v,['src','sha256','width','height'])&&typeof v.sha256==='string'&&hash.test(v.sha256)&&v.src==='/media/'+spec.name+'-'+v.sha256+'.webp'&&Number.isSafeInteger(v.width)&&Number.isSafeInteger(v.height)&&v.width>=1&&v.height>=1&&v.width<=spec.edge&&v.height<=spec.edge,'Invalid content-addressed '+spec.name+' reference');
 return {src:v.src,sha256:v.sha256,width:v.width,height:v.height,name:v.src.slice(7),maxBytes:spec.maxBytes};
}
export function imageReferences(data){
 const image=data.featuredImage;
 ensure(!Object.hasOwn(data,'inlineMedia'),'Private inline image metadata forbidden in public article sources');
 ensure(!Object.hasOwn(data,'featuredMedia'),'Private featuredMedia is forbidden in public article sources');
 const refs=publicInlineImages(data).map(p=>variantReference(p.image,VARIANTS[0]));
 if(image===undefined)return refs;
 ensure(data.draft===false&&['education','research','legislation','procedure','institution'].includes(data.type),'Public featured images require a published supported article');
 ensure(exact(image,['featured','thumbnail','alt','caption','credit'])&&text(image.alt,500)&&text(image.caption,500,true)&&text(image.credit,300),'Invalid public featured image metadata');
 return [...VARIANTS.map(spec=>variantReference(image[spec.name],spec)),...refs];
}
function realDirectory(dir){
 const st=lstatSync(dir);ensure(st.isDirectory()&&!st.isSymbolicLink(),'Unexpected directory type: '+dir);
}
function walk(dir){
 if(!existsSync(dir))return [];
 realDirectory(dir);
 return readdirSync(dir).flatMap(name=>{
  const p=join(dir,name),st=lstatSync(p);
  ensure(!st.isSymbolicLink(),'Unexpected symlink: '+p);
  if(st.isDirectory())return walk(p);
  ensure(st.isFile(),'Unexpected file type: '+p);return [p];
 });
}
function inventory(dir){
 if(!existsSync(dir))return [];
 realDirectory(dir);
 return readdirSync(dir).sort();
}
function parseArticle(file){
 const raw=readFileSync(file,'utf8');
 ensure(!/rr-inline-image:/i.test(raw),'Private inline image marker forbidden in public article sources');
 const m=raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
 ensure(m,'Missing article metadata: '+file);
 const d=parseDocument(m[1],{uniqueKeys:true});ensure(!d.errors.length,'Invalid article metadata: '+file);
 const data=d.toJS({maxAliasCount:20});
 ensure(!/rr-public-inline:/i.test(m[1]),'Public inline marker forbidden in article metadata');
 validatePublicInline(data,raw.slice(m[0].length));
 return data;
}
async function verifyImage(dir,v){
 const path=join(dir,v.name),st=lstatSync(path);
 ensure(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=v.maxBytes,'Invalid public media file: '+v.name);
 const b=readFileSync(path);
 ensure(digest(b)===v.sha256,'Public image hash mismatch: '+v.name);
 assertSanitizedWebp(b);
 const opts={failOn:'warning',limitInputPixels:1600**2},m=await sharp(b,opts).metadata();
 ensure(m.format==='webp'&&m.width===v.width&&m.height===v.height&&(!m.pages||m.pages===1)&&!m.exif&&!m.icc&&!m.xmp,'Public image metadata mismatch: '+v.name);
 await sharp(b,opts).raw().toBuffer();
 return b;
}
export async function verifyPublicMedia(root,{built=false,cloud=false}={}){
 const refs=new Map();
 for(const file of walk(join(root,'src/content/articles')).filter(p=>p.endsWith('.md'))){
  const d=parseArticle(file);
  if(cloud&&d.draft===false)ensure(typeof d.slug==='string'&&!isTestSlug(d.slug),'Synthetic article forbidden in Cloudflare build');
  if(cloud)ensure(d.inlineImages===undefined,'Public inline media delivery is not enabled for Cloudflare builds yet');
  for(const v of imageReferences(d)){
   if(refs.has(v.name))ensure(JSON.stringify(refs.get(v.name))===JSON.stringify(v),'Conflicting public media metadata');
   refs.set(v.name,v);
  }
 }
 const expected=[...refs.keys()].sort(),src=join(root,'public/media'),dest=join(root,'dist/media');
 ensure(JSON.stringify(inventory(src))===JSON.stringify(expected),'Public media inventory contains missing or unreferenced files');
 if(built)ensure(JSON.stringify(inventory(dest))===JSON.stringify(expected),'Built media inventory contains missing or unreferenced files');
 for(const v of refs.values()){
  const b=await verifyImage(src,v);
  if(built)ensure((await verifyImage(dest,v)).equals(b),'Built image differs from public source');
 }
 return {count:refs.size,files:expected};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const built=process.argv[2]==='--built',root=process.cwd(),cloud=process.env.CF_PAGES==='1';
 async function run(){
  const r=await verifyPublicMedia(root,{built,cloud});
  if(cloud){
   const commit=process.env.CF_PAGES_COMMIT_SHA;
   ensure(typeof commit==='string'&&/^[a-f0-9]{40}$/.test(commit)&&git(root,['rev-parse','HEAD'])===commit,'Cloudflare media build commit mismatch');
   ensure(!git(root,['status','--porcelain','--untracked-files=all','--','src/content/articles','public/media']),'Cloudflare build contains uncommitted article or media files');
   const tracked=git(root,['ls-files','--','public/media']).split(/\r?\n/).filter(Boolean).sort();
   ensure(JSON.stringify(tracked)===JSON.stringify(r.files.map(n=>'public/media/'+n).sort()),'Cloudflare media files must be tracked in the build commit');
  }
  console.log('Public media verified:',r.count,'immutable WebP files'+(built?' in build output':''));
 }
 run().catch(e=>{console.error('Public media validation failed:',e.message);process.exitCode=1});
}
