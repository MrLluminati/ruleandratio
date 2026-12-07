// Public-safe, runtime-neutral image format checks shared by processor and reader.
const ensure=(ok,message)=>{if(!ok)throw Error(message)};
export const specs=Object.freeze([
 Object.freeze({name:'featured',edge:1600,quality:82,maxBytes:900*1024}),
 Object.freeze({name:'thumbnail',edge:480,quality:78,maxBytes:180*1024})
]);
export async function mediaDigest(bytes){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
const ascii=(b,p,n)=>String.fromCharCode(...b.subarray(p,p+n));
export function inspectSanitizedWebp(b,spec){
 ensure(b instanceof Uint8Array&&b.length>=24&&b.length<=spec.maxBytes,'Invalid derivative size');
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 ensure(ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP'&&v.getUint32(4,true)===b.length-8,'Invalid derivative container');
 const seen=new Set();
 let p=12;
 while(p<b.length){
  ensure(p+8<=b.length,'Truncated derivative');
  const tag=ascii(b,p,4),len=v.getUint32(p+4,true),end=p+8+len;
  ensure(['VP8X','ALPH','VP8 ','VP8L'].includes(tag)&&!seen.has(tag)&&end+(len%2)<=b.length,'Unsupported derivative chunk');
  if(tag==='VP8X')ensure(p===12&&len===10&&(b[p+8]&~16)===0&&b[p+9]===0&&b[p+10]===0&&b[p+11]===0,'Unsupported extended derivative flags');
  if(tag==='ALPH')ensure(seen.has('VP8X')&&!seen.has('VP8 ')&&!seen.has('VP8L')&&len>0,'Invalid alpha chunk');
  if(len%2)ensure(b[end]===0,'Invalid derivative padding');
  seen.add(tag);p=end+len%2;
 }
 ensure(Number(seen.has('VP8 '))+Number(seen.has('VP8L'))===1&&(!seen.has('ALPH')||seen.has('VP8 ')),'Expected a single static WebP image');
 let width,height,canvas=null;
 for(let p=12;p<b.length;){
  const tag=ascii(b,p,4),len=v.getUint32(p+4,true),q=p+8;
  if(tag==='VP8X')canvas={width:1+b[q+4]+(b[q+5]<<8)+(b[q+6]<<16),height:1+b[q+7]+(b[q+8]<<8)+(b[q+9]<<16)};
  if(tag==='VP8L'){
   ensure(len>=5&&b[q]===47,'Invalid lossless WebP header');
   const bits=v.getUint32(q+1,true);
   ensure((bits>>>29)===0,'Unsupported lossless WebP version');
   width=1+(bits&16383);height=1+((bits>>>14)&16383);
  }
  if(tag==='VP8 '){
   ensure(len>=10&&(b[q]&1)===0&&b[q+3]===157&&b[q+4]===1&&b[q+5]===42,'Invalid lossy WebP header');
   width=v.getUint16(q+6,true)&16383;height=v.getUint16(q+8,true)&16383;
  }
  p=q+len+len%2;
 }
 ensure(Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width<=spec.edge&&height<=spec.edge&&(!canvas||canvas.width===width&&canvas.height===height),'Derivative dimensions exceed limit or conflict');
 return {width,height};
}
