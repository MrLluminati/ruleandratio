import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {parseDocument} from 'yaml';
import {createDerivatives,digest} from './media-derivatives.mjs';
import {inspectImage} from '../studio/media-workspace.mjs';
import {expectedBundle,verifyBundle,makePackage,verifyPackage,proposedArticle,isTestSlug} from './media-release-package.mjs';
import {sha} from './public-release-bridge.mjs';

async function fixture(){
 const original=await sharp({create:{width:80,height:40,channels:3,background:'#123456'}}).png().toBuffer();
 const asset={id:'12345678-1234-4234-8234-123456789abc',sha256:digest(original),bytes:original.length,...inspectImage(original)};
 const generated=await createDerivatives(original,asset);
 const manifest={releaseId:'87654321-1234-4234-8234-123456789abc',slug:'testing-image-upload',destination:'src/content/articles/testing-image-upload.md',revisionSha256:'a'.repeat(64),reviewId:'private-review-id',preparedAt:1790000000,image:{...asset,version:1,title:'PRIVATE TITLE',rights:'PRIVATE RIGHTS',alt:'Public alt',caption:'Public caption',credit:'Public credit'}};
 const raw=Buffer.from(JSON.stringify(manifest));
 const checked={manifest,asset,review:{created_at:1790000000},evidence:{reviewerName:'Reviewer',summary:'PRIVATE SUMMARY',featuredMedia:{note:'PRIVATE NOTE'}},draft:{data:{title:'Test article',description:'Test',slug:manifest.slug,type:'education',areas:['msme-law'],jurisdiction:'India',author:'Author',draft:true,featuredMedia:{id:asset.id,sha256:asset.sha256,version:1},sources:[{title:'Test source',url:'https://example.invalid/law',kind:'primary',pinpoint:'Section 1'}]},body:'## Test\n\nSynthetic body.\n'}};
 return {raw,checked,generated};
}
test('regenerated private package binds all three exact artifacts and excludes private metadata',async()=>{
 const {raw,checked,generated}=await fixture(),p=makePackage(raw,checked,generated);
 assert.equal(p.receipt.testOnly,true);assert.equal(p.receipt.state,'private-not-authorized-for-transfer');assert.equal(p.files.length,3);
 assert.equal(p.packageSha256,sha(p.receiptBytes));
 for(let i=0;i<p.files.length;i++){assert.equal(p.receipt.artifacts[i].sha256,sha(p.files[i].data));assert.equal(p.receipt.artifacts[i].bytes,p.files[i].data.length)}
 const article=p.files[0].data.toString(),front=parseDocument(article.split('---\n')[1]).toJS();
 assert.equal(front.draft,false);assert.equal(front.featuredImage.alt,'Public alt');assert.equal(front.featuredImage.credit,'Public credit');
 assert.equal(front.featuredImage.featured.src,'/media/'+generated.outputs[0].descriptor.file);
 assert.equal(front.featuredImage.thumbnail.sha256,generated.outputs[1].descriptor.sha256);
 for(const secret of ['PRIVATE TITLE','PRIVATE RIGHTS','PRIVATE SUMMARY','PRIVATE NOTE',checked.asset.id,checked.manifest.reviewId,checked.asset.sha256,'featuredMedia'])assert.ok(!article.includes(secret),secret);
 assert.ok(isTestSlug('image-test-2'));assert.ok(isTestSlug('rr-test-other'));assert.ok(isTestSlug('editorial-workflow-test'));assert.ok(isTestSlug('premium-workflow-test'));assert.ok(!isTestSlug('contract-law'));
 assert.throws(()=>proposedArticle({...checked,draft:{...checked.draft,data:{...checked.draft.data,featuredImage:{src:'https://untrusted.invalid'}}}},generated.manifest.variants),/Unexpected article metadata/);
});
test('bundle and package verification fail closed on changed, extra and missing bytes',async()=>{
 const {raw,checked,generated}=await fixture(),p=makePackage(raw,checked,generated),dir=mkdtempSync(join(tmpdir(),'rr-package-test-'));
 try{
  writeFileSync(join(dir,'receipt.json'),expectedBundle(raw,checked,generated));
  for(const o of generated.outputs)writeFileSync(join(dir,o.descriptor.file),o.data);
  verifyBundle(dir,raw,checked,generated);
  const f=generated.outputs[0],changed=Buffer.from(f.data);changed[changed.length-1]^=1;
  writeFileSync(join(dir,f.descriptor.file),changed);assert.throws(()=>verifyBundle(dir,raw,checked,generated),/Derivative differs/);
  writeFileSync(join(dir,f.descriptor.file),f.data);
  writeFileSync(join(dir,'extra.txt'),'extra');assert.throws(()=>verifyBundle(dir,raw,checked,generated),/Unexpected or missing/);
  rmSync(join(dir,'extra.txt'));rmSync(join(dir,'receipt.json'));writeFileSync(join(dir,'package.json'),p.receiptBytes);writeFileSync(join(dir,'article.md'),p.files[0].data);
  verifyPackage(dir,p);
  writeFileSync(join(dir,'article.md'),Buffer.from(p.files[0].data.toString().replace('Synthetic body','Different body')));assert.throws(()=>verifyPackage(dir,p),/Package artifact differs/);
  writeFileSync(join(dir,'article.md'),p.files[0].data);writeFileSync(join(dir,'package.json'),Buffer.from(p.receiptBytes.toString().replace('true','false')));assert.throws(()=>verifyPackage(dir,p),/Package receipt differs/);
  writeFileSync(join(dir,'package.json'),p.receiptBytes);rmSync(join(dir,f.descriptor.file));assert.throws(()=>verifyPackage(dir,p),/Unexpected or missing/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
