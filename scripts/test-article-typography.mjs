// RRR-FMT-001: scoped alignment checks on the actual built article routes
// and a disposable local editorial CMS. No network publication or saved edits.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createCMS} from './editorial-cms.mjs';

const widths=[320,390,640,641,768,1024,1366];
const screenAlign=width=>width<=640?'left':'justify';
const publicRoutes=[
 '/education/msme-delayed-payments-remedies/',
 '/education/msmed-act-section-15/',
 '/education/msmed-act-section-16/',
 '/education/msme-delayed-payment-eligibility/'
];
async function alignment(page,root,expected,context){
 const paragraphs=page.locator(root+' > p');
 assert.ok(await paragraphs.count()>0,'Missing narrative paragraphs: '+context);
 const styles=await paragraphs.evaluateAll(els=>els.map(el=>{
  const css=getComputedStyle(el);return {align:css.textAlign,last:css.textAlignLast};
 }));
 assert.ok(styles.every(s=>s.align===expected&&s.last==='left'),'Incorrect narrative alignment: '+context+' '+JSON.stringify(styles));
 const excluded=page.locator(root+' :is(h1,h2,h3,h4,h5,h6,li,li p,th,td,figcaption,blockquote p,pre)');
 assert.ok(await excluded.evaluateAll(els=>els.every(el=>getComputedStyle(el).textAlign!=='justify')),'Non-narrative block was justified: '+context);
}
export async function checkPublicArticleTypography(page,host){
 for(const route of publicRoutes){
  assert.equal((await page.goto(host+route)).status(),200);
  assert.equal(await page.locator('.article-body.rr-article-prose').count(),1);
  for(const width of widths){
   await page.setViewportSize({width,height:844});
   await alignment(page,'.article-body.rr-article-prose',screenAlign(width),route+' screen '+width);
   assert.ok(await page.locator('.article-header h1,.article-header .intro,#sources,#sources p,#sources li').evaluateAll(els=>els.every(el=>getComputedStyle(el).textAlign!=='justify')),'Header or references changed: '+route);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Paragraph layout overflow: '+route+' '+width);
  }
  // Print remains justified even if the browser's screen viewport is narrow.
  await page.setViewportSize({width:390,height:844});
  try{
   await page.emulateMedia({media:'print'});
   await alignment(page,'.article-body.rr-article-prose','justify',route+' print');
   assert.ok(await page.locator('#sources,#sources p,#sources li').evaluateAll(els=>els.every(el=>getComputedStyle(el).textAlign!=='justify')),'Print references changed: '+route);
  }finally{await page.emulateMedia({media:'screen'})}
 }
 console.log('RRR-FMT-001 public paragraph alignment: four published routes, seven widths, narrow-viewport print and excluded blocks passed.');
}

const fixture=[
 '---','title: Synthetic typography fixture','description: Test only','slug: fmt-test','type: education','areas: [general]','jurisdiction: TEST ONLY','author: Test author','draft: true','sources:','  - title: Synthetic source','    url: https://example.invalid/source','    kind: primary','    pinpoint: Test paragraph','---',
 '## Narrative heading','',
 'This synthetic narrative paragraph contains enough words to demonstrate the shared formatting rule across several lines without changing its substantive text.','',
 '- An example list item.','',
 '> A quotation stays unchanged.','',
 '| Heading | Value |','| --- | --- |','| Test | 1 |','',
 'A second narrative paragraph concludes the fixture.',''
].join('\n');
export async function checkEditorialTypography(browser){
 const root=mkdtempSync(join(tmpdir(),'rr-fmt-'));
 const path=join(root,'src/content/articles/test.md');
 mkdirSync(dirname(path),{recursive:true});writeFileSync(path,fixture);
 const cms=createCMS(root,0);let page;
 try{
  const origin=await cms.start();
  page=await browser.newPage({viewport:{width:1366,height:844}});
  // The editorial server and fixture remain strictly loopback-only.
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin);
  await page.locator('#queue button').filter({hasText:'Synthetic typography fixture'}).click();
  const proof='#proofArticle .proof-body.rr-article-prose';
  await page.locator(proof+' > p').first().waitFor();
  for(const width of [390,640,641,1366]){
   await page.setViewportSize({width,height:844});
   await alignment(page,proof,screenAlign(width),'editorial proof '+width);
  }
  assert.ok(await page.locator('#proofArticle > h1,#proofArticle .proof-description,#proofArticle > ol li').evaluateAll(els=>els.every(el=>getComputedStyle(el).textAlign!=='justify')),'Editorial header or references changed');
  await page.locator('[data-tab="edit"]').click();
  const raw='#rendered.rr-article-prose';
  for(const width of [390,640,641,1366]){
   await page.setViewportSize({width,height:844});
   await alignment(page,raw,screenAlign(width),'editorial raw preview '+width);
  }
  // A refresh must keep the shared scope, without saving the altered fixture.
  await page.locator('#raw').fill(fixture+'\nRefresh-only synthetic paragraph.\n');
  await page.locator('#preview').click();
  await page.locator(raw+' > p').filter({hasText:'Refresh-only synthetic paragraph.'}).waitFor();
  await alignment(page,raw,'justify','refreshed editorial preview');
  await page.setViewportSize({width:390,height:844});
  try{
   await page.emulateMedia({media:'print'});
   await alignment(page,raw,'justify','editorial preview print');
   await page.locator('[data-tab="proof"]').click();
   await alignment(page,proof,'justify','editorial proof print');
  }finally{await page.emulateMedia({media:'screen'})}
  assert.equal(readFileSync(path,'utf8'),fixture,'Read-only typography proof changed saved fixture');
  console.log('RRR-FMT-001 editorial typography: actual loopback proof/raw preview, refresh, screen/print parity and unchanged saved fixture passed.');
 }finally{
  if(page)await page.close();
  if(cms.server.listening)await new Promise(resolve=>cms.server.close(resolve));
  rmSync(root,{recursive:true,force:true});
 }
}
