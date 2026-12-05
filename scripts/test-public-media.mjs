import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stringify} from 'yaml';
import sharp from 'sharp';
import {digest,createDerivatives} from './media-derivatives.mjs';
import {inspectImage} from '../studio/media-workspace.mjs';
import {verifyPublicMedia,imageReferences} from './verify-public-media.mjs';

async function fixture(){
 const root=mkdtempSync(join(tmpdir(),'rr-public-media-test-'));
 try{
  for(const dir of ['src/content/articles','public/media','dist/media'])mkdirSync(join(root,dir),{recursive:true});
  const b=await sharp({create:{width:80,height:40,channels:3,background:'#345678'}}).png().toBuffer();
  const {outputs}=await createDerivatives(b,{id:'12345678-1234-4234-8234-123456789abc',sha256:digest(b),bytes:b.length,...inspectImage(b)});
  const ref=o=>({src:'/media/'+o.descriptor.file,sha256:o.descriptor.sha256,width:o.descriptor.width,height:o.descriptor.height});
  const data={slug:'ordinary-article',type:'education',draft:false,featuredImage:{featured:ref(outputs[0]),thumbnail:ref(outputs[1]),alt:'A synthetic image',caption:'',credit:'Synthetic fixture'}};
  const article=join(root,'src/content/articles/article.md'),save=d=>writeFileSync(article,'---\n'+stringify(d)+'---\nFixture\n');
  save(data);for(const o of outputs)for(const dir of ['public/media','dist/media'])writeFileSync(join(root,dir,o.descriptor.file),o.data);
  return {root,outputs,data,save};
 }catch(e){rmSync(root,{recursive:true,force:true});throw e}
}
test('content addressed assets have exact inventory, source hashes and identical built bytes',async()=>{
 const {root,outputs}=await fixture();
 try{
  assert.equal((await verifyPublicMedia(root,{built:true})).count,2);
  const out=outputs[0],dest=join(root,'dist/media',out.descriptor.file),src=join(root,'public/media',out.descriptor.file);
  const modified=Buffer.from(out.data);modified[modified.length-1]^=1;
  writeFileSync(dest,modified);await assert.rejects(verifyPublicMedia(root,{built:true}),/hash mismatch/);
  writeFileSync(dest,out.data);writeFileSync(src,modified);await assert.rejects(verifyPublicMedia(root),/hash mismatch/);
  writeFileSync(src,out.data);writeFileSync(join(root,'public/media/original.jpg'),'private');await assert.rejects(verifyPublicMedia(root),/unreferenced/);
  rmSync(join(root,'public/media/original.jpg'));rmSync(src);await assert.rejects(verifyPublicMedia(root),/missing/);
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('rejects draft, unsupported type, private metadata, wrong path, mismatched dimensions and cloud test slugs',async()=>{
 const {root,data,save}=await fixture();
 try{
  for(const patch of [{draft:true},{type:'news'},{featuredMedia:{id:'private'}},{featuredImage:{...data.featuredImage,rights:'private'}},{featuredImage:{...data.featuredImage,featured:{...data.featuredImage.featured,src:'https://evil.invalid/image.webp'}}}])assert.throws(()=>imageReferences({...data,...patch}));
  save({...data,featuredImage:{...data.featuredImage,featured:{...data.featuredImage.featured,width:81}}});
  await assert.rejects(verifyPublicMedia(root),/metadata mismatch/);
  for(const slug of ['testing-image-upload','rr-test-sample','editorial-workflow-test','premium-workflow-test']){
   save({...data,slug});await assert.rejects(verifyPublicMedia(root,{cloud:true}),/Synthetic article/);
   assert.equal((await verifyPublicMedia(root)).count,2);
  }
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('public media caching is isolated to verified static paths',()=>{
 const headers=readFileSync(new URL('../public/_headers',import.meta.url),'utf8').replace(/\r\n/g,'\n');
 assert.match(headers,/\/media\/\*\n  Cache-Control: public, max-age=31536000, immutable, no-transform\n  X-Content-Type-Options: nosniff/);
 assert.match(headers,/\/rr-seo-catalogue\.json\n  Access-Control-Allow-Origin: https:\/\/admin-staging\.ruleandratio\.in\n  Cache-Control: public, max-age=300/);
});
