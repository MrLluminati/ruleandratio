import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {parseDocument} from 'yaml';
import {inspectImage} from '../studio/media-workspace.mjs';
import {createDerivatives,digest,PROFILE} from './media-derivatives.mjs';
import {generateInlineMedia,makeInlinePackage,proposedInlineArticle} from './inline-media-package.mjs';
import {verifyPackage} from './media-release-package.mjs';
import {parseMediaPreparation} from './media-release-preparation.mjs';
import {parseManifest} from './public-release-bridge.mjs';
const id='12345678-1234-4234-8234-123456789abc',other='87654321-1234-4234-8234-123456789abc';
async function fixture(hero=false){
 const original=await sharp({create:{width:80,height:40,channels:3,background:'#123456'}}).png().toBuffer();
 const another=await sharp({create:{width:40,height:80,channels:3,background:'#654321'}}).png().toBuffer();
 const image=(id,version,b,caption)=>({id,version,sha256:digest(b),bytes:b.length,...inspectImage(b),title:'PRIVATE TITLE',alt:'Reviewed alternative',caption,credit:'Public credit',rights:'PRIVATE RIGHTS'});
 const a=image(id,1,original,'First'),b=image(id,2,original,'Second version'),c=image(other,1,another,'Third');
 const placements=[a,b,a,c].map((image,i)=>({occurrence:i+1,image}));
 const slug='ordinary-article',manifest={schema:'rr.inline-media-preparation.v1',state:'private-preparation-only',target:'public',profile:PROFILE,releaseId:other,slug,destination:'src/content/articles/'+slug+'.md',revisionSha256:'a'.repeat(64),reviewId:'PRIVATE REVIEW ID',preparedAt:1790000000,placements,featured:hero?b:null};
 const ref=({id,version,sha256})=>({id,version,sha256});
 const checked={manifest,assets:[a,b,c].map(x=>({...x,alt_text:x.alt,rights_note:x.rights})),review:{created_at:1790000000},evidence:{reviewerName:'Reviewer',summary:'PRIVATE SUMMARY'},draft:{data:{title:'Article',description:'Description',slug,type:'education',areas:['msme-law'],jurisdiction:'India',author:'Author',draft:true,sources:[{title:'Source',url:'https://example.invalid/law',kind:'primary',pinpoint:'Section 1'}],inlineMedia:[a,b,c].map(ref),...(hero?{featuredMedia:ref(b)}:{})},body:placements.map(({image},i)=>'Paragraph '+(i+1)+'\n\n[[rr-inline-image:'+image.id+':'+image.version+']]').join('\n\n')+'\n'}};
 const raw=Buffer.from(JSON.stringify(manifest)),calls=[];
 const generate=asset=>{calls.push(asset.id);return createDerivatives(asset.id===id?original:another,asset)};
 return {raw,checked,generate,calls};
}
test('inline-only package preserves each placement, deduplicates bytes and excludes private metadata',async()=>{
 const f=await fixture(),g=await generateInlineMedia(f.checked,f.generate),p=makeInlinePackage(f.raw,f.checked,g);
 assert.deepEqual(f.calls,[id,other]);assert.equal(p.files.length,3);assert.equal(p.receipt.schema,'rr.inline-media-release-package.v1');assert.equal(p.receipt.state,'private-not-authorized-for-transfer');
 assert.ok(p.files.slice(1).every(x=>x.name.startsWith('featured-')));
 const article=p.files[0].data.toString(),data=parseDocument(article.split('---\n')[1]).toJS();
 assert.equal(data.featuredImage,undefined);assert.equal(data.inlineImages.length,4);assert.equal(data.inlineImages[0].image.src,data.inlineImages[1].image.src);assert.equal(data.inlineImages[0].image.src,data.inlineImages[2].image.src);assert.notEqual(data.inlineImages[0].image.src,data.inlineImages[3].image.src);
 assert.equal(data.inlineImages[1].caption,'Second version');
 assert.deepEqual([...article.matchAll(/\[\[rr-public-inline:(\d+)\]\]/g)].map(m=>m[1]),['1','2','3','4']);
 for(const secret of [id,other,'PRIVATE TITLE','PRIVATE RIGHTS','PRIVATE REVIEW ID','PRIVATE SUMMARY','inlineMedia','rr-inline-image:'])assert.ok(!article.includes(secret),secret);
 assert.throws(()=>parseMediaPreparation(f.raw));assert.throws(()=>parseManifest(f.raw));
});
test('featured image reuses full WebP and adds exactly one thumbnail',async()=>{
 const f=await fixture(true),g=await generateInlineMedia(f.checked,f.generate),p=makeInlinePackage(f.raw,f.checked,g);
 assert.deepEqual(f.calls,[id,other]);assert.equal(p.files.length,4);assert.equal(p.files.filter(x=>x.name.startsWith('thumbnail-')).length,1);
 const data=parseDocument(p.files[0].data.toString().split('---\n')[1]).toJS();
 assert.deepEqual(data.featuredImage.featured,data.inlineImages[1].image);assert.equal(data.featuredImage.caption,'Second version');
});
test('rejects altered registry, unexpected private metadata, marker injection and synthetic identity',async()=>{
 const f=await fixture(),g=await generateInlineMedia(f.checked,f.generate);
 for(const mutate of [d=>d.draft.data.inlineMedia[0].sha256='b'.repeat(64),d=>d.draft.data.unknown='private',d=>d.draft.body+='\n[[rr-public-inline:1]]\n',d=>d.manifest.slug='image-test-2',d=>d.manifest.placements.reverse()]){
  const c=structuredClone(f.checked);mutate(c);assert.throws(()=>proposedInlineArticle(c,g));
 }
 const bad=structuredClone(f.checked);bad.assets[0].bytes++;await assert.rejects(generateInlineMedia(bad,f.generate),/Registry binding/);
 const damaged=async a=>{const result=await f.generate(a);result.outputs[0].data[0]^=1;return result};
 await assert.rejects(generateInlineMedia(f.checked,damaged),/Invalid regenerated derivative/);
});
test('exact private package rejects modified, extra and missing artifacts',async()=>{
 const f=await fixture(),g=await generateInlineMedia(f.checked,f.generate),p=makeInlinePackage(f.raw,f.checked,g),dir=mkdtempSync(join(tmpdir(),'rr-inline-package-'));
 try{
  for(const x of p.files)writeFileSync(join(dir,x.name),x.data);
  writeFileSync(join(dir,'package.json'),p.receiptBytes);verifyPackage(dir,p);
  writeFileSync(join(dir,'extra.txt'),'extra');assert.throws(()=>verifyPackage(dir,p),/Unexpected or missing/);rmSync(join(dir,'extra.txt'));
  const x=p.files[1];writeFileSync(join(dir,x.name),Buffer.alloc(x.data.length));assert.throws(()=>verifyPackage(dir,p),/Package artifact differs/);
  rmSync(join(dir,x.name));assert.throws(()=>verifyPackage(dir,p),/Unexpected or missing/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
