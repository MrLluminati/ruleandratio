import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {createDerivatives,digest,assertSanitizedWebp,VARIANTS} from './media-derivatives.mjs';
import {inspectImage} from '../studio/media-workspace.mjs';
const record=bytes=>({id:'12345678-1234-4234-8234-123456789abc',sha256:digest(bytes),bytes:bytes.length,...inspectImage(bytes)});
test('orients JPEG before resizing, removes embedded EXIF and binds hashes',async()=>{
 const source=await sharp({create:{width:1800,height:900,channels:3,background:'#336699'}}).jpeg().withMetadata({orientation:6}).toBuffer();
 assert.ok((await sharp(source).metadata()).exif);
 const r=record(source),{manifest,outputs}=await createDerivatives(source,r);
 assert.deepEqual(manifest.oriented,{width:900,height:1800});
 assert.equal(manifest.state,'private-not-authorized-for-release');
 assert.equal(manifest.source.sha256,r.sha256);
 assert.deepEqual(outputs.map(x=>[x.descriptor.width,x.descriptor.height]),[[800,1600],[240,480]]);
 for(const [i,o] of outputs.entries()){
  assert.equal(o.descriptor.sha256,digest(o.data));assert.equal(o.descriptor.bytes,o.data.length);
  assert.ok(o.data.length<=VARIANTS[i].maxBytes);assert.ok(assertSanitizedWebp(o.data));
  const m=await sharp(o.data).metadata();assert.equal(m.exif,undefined);assert.equal(m.icc,undefined);assert.equal(m.xmp,undefined);
 }
 assert.equal(digest(source),r.sha256);
});
test('transparent PNG and static WebP preserve alpha and do not upscale',async()=>{
 for(const kind of ['png','webp']){
  const source=await sharp({create:{width:87,height:53,channels:4,background:{r:40,g:50,b:60,alpha:.5}}}).toFormat(kind).toBuffer();
  const {outputs}=await createDerivatives(source,record(source));
  for(const o of outputs){assert.equal(o.descriptor.width,87);assert.equal(o.descriptor.height,53);assert.equal((await sharp(o.data).metadata()).hasAlpha,true);}
 }
});
test('rejects tampered original, mismatched registration and metadata in derivative',async()=>{
 const source=await sharp({create:{width:100,height:50,channels:3,background:'#123456'}}).png().toBuffer(),r=record(source);
 await assert.rejects(createDerivatives(source,{...r,sha256:'0'.repeat(64)}),/SHA-256/);
 await assert.rejects(createDerivatives(source,{...r,width:101}),/header mismatch/);
 const {outputs}=await createDerivatives(source,r),b=outputs[0].data;
 const extra=Buffer.concat([b,Buffer.from('EXIF'),Buffer.from([2,0,0,0,1,2])]);extra.writeUInt32LE(extra.length-8,4);
 assert.throws(()=>assertSanitizedWebp(extra),/Unexpected WebP chunk/);
 assert.throws(()=>assertSanitizedWebp(Buffer.concat([b,Buffer.from([1])])),/Invalid WebP container/);
});
