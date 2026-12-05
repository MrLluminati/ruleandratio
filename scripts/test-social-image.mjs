import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdtempSync,mkdirSync,copyFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import sharp from 'sharp';
import {fallbackSocialImage,resolveSocialImage} from '../src/lib/social-image.mjs';
import {brandSocialImage,buildSocialImage} from './build-social-image.mjs';
const canonical='https://example.invalid/research/example/',absolute=path=>new URL(path,canonical).href;
const sha256='a'.repeat(64),featured={src:'/media/featured-'+sha256+'.webp',sha256,width:960,height:540},image={featured,alt:'Reviewed diagram',caption:'Caption',credit:'Source'};
test('uses only confirmed public image URLs and metadata, with a branded fallback',()=>{
 assert.equal(resolveSocialImage(image,undefined,absolute),undefined);
 assert.deepEqual(resolveSocialImage(undefined,canonical,absolute),{...fallbackSocialImage,url:absolute(fallbackSocialImage.src),articleSpecific:false});
 assert.deepEqual(resolveSocialImage(image,canonical,absolute),{src:featured.src,width:960,height:540,alt:image.alt,mime:'image/webp',url:absolute(featured.src),articleSpecific:true});
 for(const patch of [{src:'https://external.invalid/image.webp'},{src:'/private/original.jpg'},{src:'/media/thumbnail-'+sha256+'.webp'},{width:0},{height:1700},{sha256:'bad'}])assert.throws(()=>resolveSocialImage({...image,featured:{...featured,...patch}},canonical,absolute));
 assert.throws(()=>resolveSocialImage(image,canonical,()=> 'https://evil.invalid'+featured.src),/canonical origin/);
});
test('brand artwork produces a raster PNG with correct dimensions and no metadata',async()=>{
 const root=mkdtempSync(join(tmpdir(),'rr-social-fixture-'));
 try{
  mkdirSync(join(root,'public/brand'),{recursive:true});
  for(const name of ['monogram.svg','wordmark.svg'])copyFileSync(resolve('public/brand',name),join(root,'public/brand',name));
  const b=await brandSocialImage(root),m=await sharp(b).metadata();
  assert.equal(m.format,'png');assert.equal(m.width,1200);assert.equal(m.height,630);assert.equal(m.hasAlpha,false);
  assert.ok(!m.exif&&!m.icc&&!m.xmp&&b.length<1024*1024);
  const raw=await sharp(b).removeAlpha().raw().toBuffer();
  assert.ok(raw.some(x=>x<200),'Artwork must not be blank');
  const output=await buildSocialImage(root);
  assert.equal(output,join(root,'dist/brand/social-card-v1.png'));
  assert.deepEqual(readFileSync(output),b);
  await assert.rejects(buildSocialImage(root),/EEXIST/);
 }finally{rmSync(root,{recursive:true,force:true})}
});
