import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {inspectImage,MAX_IMAGE_BYTES} from '../studio/media-workspace.mjs';

export const PROFILE='rr.webp.v1';
export const VARIANTS=Object.freeze([{name:'featured',edge:1600,quality:82,maxBytes:900*1024},{name:'thumbnail',edge:480,quality:78,maxBytes:180*1024}].map(Object.freeze));
const ensure=(ok,message)=>{if(!ok)throw Error(message)};
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const inputOptions={failOn:'warning',limitInputPixels:24000000,animated:false};
const format={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};

// Enforce a narrow static WebP container; no EXIF, ICC, XMP, animation,
// unknown chunks, padding payloads or trailing bytes are accepted.
export function assertSanitizedWebp(bytes){
 const b=Buffer.from(bytes);
 ensure(b.length>=24&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'&&b.readUInt32LE(4)===b.length-8,'Invalid WebP container');
 const seen=[];
 for(let p=12;p<b.length;){
  ensure(p+8<=b.length,'Truncated WebP chunk');
  const tag=b.toString('ascii',p,p+4),size=b.readUInt32LE(p+4),end=p+8+size;
  ensure(['VP8X','ALPH','VP8 ','VP8L'].includes(tag)&&!seen.includes(tag)&&end+(size%2)<=b.length,'Unexpected WebP chunk');
  if(tag==='VP8X')ensure(p===12&&size===10&&(b[p+8]&~16)===0&&b[p+9]===0&&b[p+10]===0&&b[p+11]===0,'Unexpected extended WebP features');
  if(size%2)ensure(b[end]===0,'Invalid WebP padding');
  seen.push(tag);p=end+size%2;
 }
 ensure(Number(seen.includes('VP8 '))+Number(seen.includes('VP8L'))===1,'WebP must contain one static image');
 ensure(!seen.includes('ALPH')||seen.includes('VP8X')&&seen.includes('VP8 '),'Unexpected alpha chunk');
 return true;
}
export async function createDerivatives(original,record){
 ensure(original instanceof Uint8Array&&original.byteLength<=MAX_IMAGE_BYTES,'Original exceeds processing limit');
 ensure(record&&uuid.test(record.id)&&/^[a-f0-9]{64}$/.test(record.sha256)&&Number.isSafeInteger(record.bytes)&&record.bytes===original.byteLength&&digest(original)===record.sha256,'Original does not match registered SHA-256 and size');
 const input=Buffer.from(original),header=inspectImage(input);
 ensure(header.mime===record.mime&&header.width===record.width&&header.height===record.height,'Registered image header mismatch');
 const meta=await sharp(input,inputOptions).metadata();
 ensure(meta.format===format[record.mime]&&meta.width===record.width&&meta.height===record.height&&(!meta.pages||meta.pages===1),'Invalid or animated source image');
 // Decode to pixels once, applying EXIF orientation and converting to sRGB.
 // Re-encode from pixels, not the source container, so metadata cannot be copied.
 const decoded=await sharp(input,inputOptions).autoOrient().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
 const {width,height,channels}=decoded.info;
 ensure(width>0&&height>0&&width<=6000&&height<=6000&&width*height<=24000000&&[3,4].includes(channels),'Unexpected decoded image dimensions or channels');
 const outputs=[];
 for(const spec of VARIANTS){
  let data,info,quality;
  for(const q of [spec.quality,spec.quality-10,spec.quality-20,50]){
   const result=await sharp(decoded.data,{raw:{width,height,channels},limitInputPixels:24000000}).resize({width:spec.edge,height:spec.edge,fit:'inside',withoutEnlargement:true}).webp({quality:q,effort:4,alphaQuality:90}).toBuffer({resolveWithObject:true});
   if(result.data.length<=spec.maxBytes){({data,info}=result);quality=q;break}
  }
  ensure(data,'Image cannot meet derivative size limit; use a simpler image');
  assertSanitizedWebp(data);
  const check=await sharp(data,{failOn:'warning',limitInputPixels:spec.edge**2}).metadata();
  ensure(check.format==='webp'&&check.width===info.width&&check.height===info.height&&!check.exif&&!check.icc&&!check.xmp&&(!check.pages||check.pages===1),'Derivative metadata verification failed');
  ensure(info.width<=Math.min(width,spec.edge)&&info.height<=Math.min(height,spec.edge)&&Math.abs(info.width*height-info.height*width)<=Math.max(width,height),'Derivative aspect ratio or size mismatch');
  await sharp(data,{failOn:'warning',limitInputPixels:spec.edge**2}).raw().toBuffer();
  const sha256=digest(data);
  outputs.push({data,descriptor:{variant:spec.name,file:spec.name+'-'+sha256+'.webp',sha256,bytes:data.length,mime:'image/webp',width:info.width,height:info.height,quality}});
 }
 return {manifest:{schema:'rr.media-derivatives.v1',state:'private-not-authorized-for-release',profile:PROFILE,source:{id:record.id,sha256:record.sha256,bytes:record.bytes,mime:record.mime,width:record.width,height:record.height},oriented:{width,height},encoder:{sharp:sharp.versions.sharp,vips:sharp.versions.vips},variants:outputs.map(x=>x.descriptor)},outputs};
}
