import {specs,mediaDigest,inspectSanitizedWebp} from './media-format.mjs';
const fail=()=>{throw Error('Invalid public media snapshot')};
const ensure=v=>{if(!v)fail()};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const text=(s,max,empty=false)=>typeof s==='string'&&s.length<=max&&(empty||s.trim().length>0)&&!/[\u0000-\u001f\u007f]/u.test(s);
const hash=/^[a-f0-9]{64}$/;
export const mediaPathPattern=/^\/portal-media\/(featured|thumbnail)-([a-f0-9]{64})\.webp$/;
export const privateMarker=/rr-inline-image:/i;
export const publicMarker=/rr-public-inline:/i;
const marker=/^\[\[rr-public-inline:([1-8])\]\]$/;
export function validateDescriptor(d,variant){
 const spec=specs.find(s=>s.name===variant);
 ensure(spec&&exact(d,['variant','sha256','bytes','mime','width','height','src'])&&d.variant===variant&&typeof d.sha256==='string'&&hash.test(d.sha256)&&d.src==='/portal-media/'+variant+'-'+d.sha256+'.webp'&&d.mime==='image/webp'&&Number.isSafeInteger(d.bytes)&&d.bytes>=24&&d.bytes<=spec.maxBytes&&Number.isSafeInteger(d.width)&&Number.isSafeInteger(d.height)&&d.width>=1&&d.height>=1&&d.width<=spec.edge&&d.height<=spec.edge);
 return d;
}
const metadata=p=>ensure(text(p.alt,500)&&text(p.caption,500,true)&&text(p.credit,300));
export const descriptorKey=d=>d.variant+'-'+d.sha256;
export function publicMediaDescriptors(p){
 const refs=[];
 if(p.featuredImage!==undefined){
  const f=p.featuredImage;ensure(exact(f,['featured','thumbnail','alt','caption','credit']));metadata(f);
  refs.push(validateDescriptor(f.featured,'featured'),validateDescriptor(f.thumbnail,'thumbnail'));
 }
 if(p.inlineImages!==undefined){
  ensure(Array.isArray(p.inlineImages)&&p.inlineImages.length>=1&&p.inlineImages.length<=8);
  for(const i of p.inlineImages){ensure(exact(i,['image','alt','caption','credit']));metadata(i);refs.push(validateDescriptor(i.image,'featured'))}
 }
 const unique=new Map();
 for(const d of refs){
  const key=descriptorKey(d),old=unique.get(key);
  ensure(!old||['bytes','width','height','mime','src'].every(k=>old[k]===d[k]));
  unique.set(key,d);
 }
 return [...unique.values()];
}
export function validatePublicMedia(p,tokens){
 const refs=publicMediaDescriptors(p);
 ensure(p.schema==='rr.public-article.v2'&&refs.length>0&&!privateMarker.test(p.body));
 const placements=p.inlineImages??[],found=[],lines=p.body.replace(/\r\n?/g,'\n').split('\n');
 for(const [i,line] of lines.entries()){
  if(!publicMarker.test(line))continue;
  const m=marker.exec(line);
  ensure(m&&Number(m[1])===found.length+1&&(i===0||!lines[i-1].trim())&&(i===lines.length-1||!lines[i+1].trim()));
  found.push(line);
 }
 const actual=tokens.filter((t,i)=>t.type==='inline'&&tokens[i-1]?.type==='paragraph_open'&&tokens[i-1].level===0&&tokens[i+1]?.type==='paragraph_close'&&publicMarker.test(t.content)).map(t=>t.content);
 ensure(found.length===placements.length&&actual.length===found.length&&actual.every((s,i)=>s===found[i]));
 return refs;
}
export function replaceInlineTokens(tokens,placements,render){
 let index=0;
 for(let i=0;i<tokens.length-2;i++){
  const t=tokens[i+1];
  if(tokens[i].type==='paragraph_open'&&tokens[i].level===0&&t?.type==='inline'&&t.content==='[[rr-public-inline:'+(index+1)+']]'&&tokens[i+2].type==='paragraph_close'){
   ensure(placements[index]);tokens[i].type='html_block';tokens[i].content=render(placements[index++])+'\n';tokens.splice(i+1,2);
  }
 }
 ensure(index===placements.length);
 return tokens;
}
export async function readVerifiedDerivative(bucket,d){
 validateDescriptor(d,d.variant);
 ensure(bucket&&typeof bucket.get==='function');
 const o=await bucket.get('derivatives/'+descriptorKey(d)+'.webp');
 ensure(o&&o.size===d.bytes);
 const bytes=new Uint8Array(await o.arrayBuffer());
 ensure(bytes.length===d.bytes&&await mediaDigest(bytes)===d.sha256);
 const dims=inspectSanitizedWebp(bytes,specs.find(s=>s.name===d.variant));
 ensure(dims.width===d.width&&dims.height===d.height);
 return bytes;
}
