import {test} from 'node:test';
import {load} from './html-dom.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stringify} from 'yaml';
import sharp from 'sharp';
import {digest,createDerivatives} from './media-derivatives.mjs';
import {inspectImage} from '../studio/media-workspace.mjs';
import {verifyPublicMedia,imageReferences,verifyInlineArticleHtml} from './verify-public-media.mjs';
import {validatePublicInline,renderPublicInline} from '../src/lib/public-inline-images.mjs';

async function fixture(){
 const root=mkdtempSync(join(tmpdir(),'rr-public-media-test-'));
 try{
  for(const dir of ['src/content/articles','public/media','dist/media'])mkdirSync(join(root,dir),{recursive:true});
  const b=await sharp({create:{width:80,height:40,channels:3,background:'#345678'}}).png().toBuffer();
  const {outputs}=await createDerivatives(b,{id:'12345678-1234-4234-8234-123456789abc',sha256:digest(b),bytes:b.length,...inspectImage(b)});
  const ref=o=>({src:'/media/'+o.descriptor.file,sha256:o.descriptor.sha256,width:o.descriptor.width,height:o.descriptor.height});
  const data={slug:'ordinary-article',type:'education',draft:false,featuredImage:{featured:ref(outputs[0]),thumbnail:ref(outputs[1]),alt:'A synthetic image',caption:'',credit:'Synthetic fixture'}};
  const article=join(root,'src/content/articles/article.md'),save=(d,body='Fixture\n')=>writeFileSync(article,'---\n'+stringify(d)+'---\n'+body);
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
 const rules=headers.trim().split(/\n\s*\n/).map(block=>{
  const [pattern,...lines]=block.split('\n');
  assert.ok(['/*','/media/*','/rr-seo-catalogue.json'].includes(pattern),'Unexpected Pages header scope: '+pattern);
  return {pattern,entries:lines.map(line=>{
   const colon=line.indexOf(':');assert.ok(colon>0,'Invalid header directive');
   return [line.slice(0,colon).trim().toLowerCase(),line.slice(colon+1).trim()];
  })};
 });
 assert.deepEqual(rules.map(r=>r.pattern).sort(),['/*','/media/*','/rr-seo-catalogue.json'].sort());
 const effective=path=>{
  const out=new Map();
  for(const {pattern,entries} of rules){
   if(!(pattern.endsWith('*')?path.startsWith(pattern.slice(0,-1)):path===pattern))continue;
   for(const [name,value] of entries){
    assert.ok(!out.has(name),'Duplicate matching header: '+name+' at '+path);
    out.set(name,value);
   }
  }
  return out;
 };
 const media=effective('/media/featured-'+ 'a'.repeat(64)+'.webp');
 assert.equal(media.get('cache-control'),'public, max-age=31536000, immutable, no-transform');
 assert.equal(media.get('x-content-type-options'),'nosniff');
 assert.equal(media.has('access-control-allow-origin'),false);
 const catalogue=effective('/rr-seo-catalogue.json');
 assert.equal(catalogue.get('access-control-allow-origin'),'https://admin-staging.ruleandratio.in');
 assert.equal(catalogue.get('cache-control'),'public, max-age=300');
 assert.equal(catalogue.get('x-content-type-options'),'nosniff');
 for(const path of ['/','/education/example/','/media-other/example.webp','/rr-seo-catalogue.json.bak','/search.js']){
  const other=effective(path);
  assert.equal(other.get('x-content-type-options'),'nosniff');
  assert.equal(other.has('cache-control'),false,'Special cache policy leaked to '+path);
  assert.equal(other.has('access-control-allow-origin'),false,'Catalogue CORS leaked to '+path);
 }
});

test('public inline placements use existing full derivatives, require ordered markers and exact built figures',async()=>{
 const {root,data,outputs,save}=await fixture();
 const image={image:data.featuredImage.featured,alt:'Inline image',caption:'Caption',credit:'Credit'};
 const inline={...data,inlineImages:[image,{...image,caption:'Repeated placement'}]};
 const body='First.\n\n[[rr-public-inline:1]]\n\nSecond.\n\n[[rr-public-inline:2]]\n';
 try{
  const route=join(root,'dist/education/ordinary-article'),page=join(route,'index.html');
  mkdirSync(route,{recursive:true});
  const builtHtml=d=>'<article class="article-shell">'+(d.featuredImage?'<figure class="article-featured-image"><img src="'+d.featuredImage.featured.src+'" alt="'+d.featuredImage.alt+'" width="'+d.featuredImage.featured.width+'" height="'+d.featuredImage.featured.height+'"><figcaption><span class="publication-image-credit">Image: '+d.featuredImage.credit+'</span></figcaption></figure>':'')+'<div class="article-body">'+renderPublicInline(d,'<p>First.</p><p>[[rr-public-inline:1]]</p><p>Second.</p><p>[[rr-public-inline:2]]</p>')+'</div></article>';
  save(inline,body);writeFileSync(page,builtHtml(inline));
  assert.equal((await verifyPublicMedia(root,{built:true,cloud:true})).count,2);
  for(const bad of [builtHtml(inline).replace('loading="lazy"','loading="eager"'),builtHtml(inline).replace('Repeated placement','Wrong'),builtHtml(inline).replace('</div></article>','<img src="https://example.invalid/x"></div></article>'),builtHtml(inline).replace('decoding="async"','decoding="async" onerror="alert(1)"')]){
   writeFileSync(page,bad);await assert.rejects(verifyPublicMedia(root,{built:true,cloud:true}),/Built inline/i);
  }
  writeFileSync(page,builtHtml(inline));
  save({...inline,slug:'image-test-2'},body);await assert.rejects(verifyPublicMedia(root,{cloud:true}),/Synthetic article/);save(inline,body);
  for(const invalid of [body.replace(':2',':1'),body.replace(':1',':3'),body.replace('[[rr-public-inline:2]]',''),body.replace('[[rr-public-inline:1]]','> [[rr-public-inline:1]]'),'~~~\n\n'+body+'\n~~~\n',body.replace('First.\n\n','First.\n')]){
   save(inline,invalid);await assert.rejects(verifyPublicMedia(root),/inline/i);
  }
  save(data,body);await assert.rejects(verifyPublicMedia(root),/marker count/);
  for(const bad of [{...inline,draft:true},{...inline,type:'news'},{...inline,inlineMedia:[]},{...inline,inlineImages:[]},{...inline,inlineImages:[{...image,rights:'private'}]},{...inline,inlineImages:[{...image,image:{...image.image,src:'https://example.invalid/image.webp'}}]}])assert.throws(()=>imageReferences(bad));
  const only={...inline};delete only.featuredImage;
  save(only,body);writeFileSync(page,builtHtml(only));
  await assert.rejects(verifyPublicMedia(root),/unreferenced/);
  for(const dir of ['public/media','dist/media'])rmSync(join(root,dir,outputs[1].descriptor.file));
  assert.equal((await verifyPublicMedia(root,{built:true})).count,1);
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('static inline renderer emits safe semantic figures in placement order',()=>{
 const hash='a'.repeat(64),image={image:{src:'/media/featured-'+hash+'.webp',sha256:hash,width:80,height:40},alt:'<script> "literal"',caption:'<b> caption',credit:'Credit & attribution'};
 const data={draft:false,type:'education',inlineImages:[image,{...image,caption:''}]};
 const body='[[rr-public-inline:1]]\n\n[[rr-public-inline:2]]';
 assert.equal(validatePublicInline(data,body).length,2);
 const html='<p>Before</p><p>[[rr-public-inline:1]]</p><h2 id="heading">Between</h2><p>[[rr-public-inline:2]]</p><p>After</p>';
 const $=load(renderPublicInline(data,html),{},false),figures=$('figure.article-inline-image');
 assert.equal(figures.length,2);
 const img=figures.eq(0).find('img');
 for(const [key,value] of Object.entries({src:image.image.src,alt:image.alt,width:'80',height:'40',loading:'lazy',decoding:'async'}))assert.equal(img.attr(key),value);
 assert.equal(figures.eq(0).find('.publication-image-caption').text(),image.caption);
 assert.equal(figures.eq(0).find('b,script').length,0);
 assert.equal(figures.eq(0).find('.publication-image-credit').text(),'Image: Credit & attribution');
 assert.equal(figures.eq(1).find('.publication-image-caption').length,0);
 assert.equal(figures.eq(0).prev().text(),'Before');
 assert.equal(figures.eq(0).next().attr('id'),'heading');
 assert.equal(figures.eq(1).next().text(),'After');
 for(const invalid of ['',html.replace(':2',':1'),html.replace('<p>[[rr-public-inline:1]]</p>','<blockquote><p>[[rr-public-inline:1]]</p></blockquote>'),html.replace('[[rr-public-inline:1]]','<strong>[[rr-public-inline:1]]</strong>'),html+'<code>rr-public-inline:3</code>'])assert.throws(()=>renderPublicInline(data,invalid),/inline/i);
 assert.equal(renderPublicInline({draft:false,type:'education'},'<p>Unchanged</p>'),'<p>Unchanged</p>');
});
