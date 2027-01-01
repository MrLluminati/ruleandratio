import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,statSync,readFileSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {publisher,trustLinks} from '../src/lib/trust-policy.mjs';
import {checkPublicArticleTypography,checkEditorialTypography} from './test-article-typography.mjs';
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.wasm':'application/wasm','.webp':'image/webp'};
// Model only the exact/prefix paths in this project's static Pages header file.
// This local fixture is not a Cloudflare edge or analytics injection test.
function loadPagesHeaders(root){
 const rules=readFileSync(resolve(root,'_headers'),'utf8').trim().split(/\r?\n\s*\r?\n/).map(block=>{
  const [pattern,...lines]=block.split(/\r?\n/);
  return {pattern,headers:lines.map(line=>{const colon=line.indexOf(':');assert.ok(colon>0);return [line.slice(0,colon).trim().toLowerCase(),line.slice(colon+1).trim()];})};
 });
 return path=>{
  const headers={};
  for(const {pattern,headers:entries} of rules)if(pattern.endsWith('*')?path.startsWith(pattern.slice(0,-1)):path===pattern){
   for(const [key,value] of entries){assert.ok(!(key in headers),'Unexpected duplicate matched header: '+key);headers[key]=value;}
  }
  return headers;
 };
}
async function checkHeaderFixture(page,host){
 const response=await page.request.get(host+'/');assert.equal(response.status(),200);
 const headers=response.headers();
 assert.equal(headers['x-content-type-options'],'nosniff');
 assert.equal(headers['x-frame-options'],'DENY');
 assert.equal(headers['referrer-policy'],'strict-origin-when-cross-origin');
 assert.equal(headers['permissions-policy'],'camera=(), microphone=(), geolocation=()');
 assert.match(headers['content-security-policy-report-only'],/script-src 'self' 'wasm-unsafe-eval' https:\/\/static\.cloudflareinsights\.com/);
 assert.match(headers['content-security-policy-report-only'],/worker-src 'self' blob:/);
 assert.match(headers['content-security-policy-report-only'],/connect-src 'self' https:\/\/cloudflareinsights\.com/);
 assert.equal(headers['content-security-policy'],undefined);
 assert.equal(headers['access-control-allow-origin'],undefined);
}
async function checkMsmeEstimator(page,host){
  await page.goto(host+'/tools/msme-interest-calculator/');
  await page.locator('#msme-form').waitFor({state:'visible'});
  await page.locator('[name="asOf"]').fill('2025-01-27');
  await page.locator('#invoice-list [data-field="amount"]').fill('100000');
  await page.locator('#invoice-list [data-field="acceptance"]').fill('2025-01-01');
  await page.locator('#msme-form input[type="checkbox"]').check();
  await page.locator('#msme-form button[type="submit"]').click();
  assert.equal(await page.locator('#msme-interest').innerText(),'₹554.79');
  await page.locator('#rate-mode').selectOption('manual');
  await page.locator('#rate-list [data-field="from"]').fill('2025-01-01');
  await page.locator('#rate-list [data-field="to"]').fill('2026-01-01');
  await page.locator('#rate-list [data-field="rate"]').fill('6');
  await page.locator('#rate-list [data-field="source"]').fill('Synthetic test rate only');
  await page.locator('#msme-form input[type="checkbox"]').check();
  await page.locator('#msme-form button[type="submit"]').click();
  assert.equal(await page.locator('#msme-interest').innerText(),'₹493.15');
  assert.equal(await page.locator('#msme-rows tr').count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'MSME calculator overflow');
  await page.locator('#rate-list [data-field="from"]').fill('2025-01-20');
  await page.locator('#msme-form button[type="submit"]').click();
  assert.match(await page.locator('#msme-status').innerText(),/Missing bank-rate coverage/);
  assert.ok(!(await page.locator('#msme-result').isVisible()));
  await page.locator('#rate-list [data-field="from"]').fill('2025-01-01');
  await page.locator('#invoice-list [data-add-payment]').click();
  await page.locator('[data-payment="date"]').fill('2025-01-22');
  await page.locator('[data-payment="amount"]').fill('30000');
  await page.locator('[data-payment="mode"]').selectOption('principal-only');
  await page.locator('#msme-form button[type="submit"]').click();
  assert.equal(await page.locator('#msme-principal').innerText(),'₹70,000.00');
  assert.equal(await page.locator('#msme-interest').innerText(),'₹419.18');
  assert.equal(await page.locator('#msme-payments-result tr').count(),1);
  const [csv]=await Promise.all([page.waitForEvent('download'),page.locator('#msme-csv').click()]);
  assert.equal(csv.suggestedFilename(),'rule-and-ratio-msme-estimate.csv');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Payment calculator overflow');
  console.log('MSME estimator browser checks passed.');
}
export async function testSearch({launch=false,navigationOnly=false,accountHref,coverage,realArticle,distDir='dist',msmeFixtureOnly=false}={}){
 const root=resolve(distDir);
 const headersFor=loadPagesHeaders(root);
 const server=createServer((req,res)=>{
  try{
   const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
   let file=resolve(root,'.'+path);
   if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
   if(statSync(file).isDirectory())file=resolve(file,'index.html');
   const stat=statSync(file);
   res.writeHead(200,{...headersFor(path),'Content-Type':contentTypes[extname(file)]||'application/octet-stream','Content-Length':stat.size});
   createReadStream(file).pipe(res);
  }catch{res.writeHead(404).end('Not found')}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const host='http://127.0.0.1:'+server.address().port;
  await checkHeaderFixture(page,host);
  let cspDiagnostics=0;
  page.on('console',msg=>{if(/report.only|content security policy/i.test(msg.text()))cspDiagnostics++;});
  page.once('close',()=>console.log('Local browser CSP diagnostic messages (not edge or analytics proof): '+cspDiagnostics));
  if(msmeFixtureOnly){await checkMsmeEstimator(page,host);return;}
  if(launch){
   assert.ok(coverage,'Production coverage fixture required');
   await page.goto(host+'/search/');
   const indexed=await page.evaluate(async()=>{const pf=await import('/pagefind/pagefind.js');const result=await pf.search(null);return Promise.all(result.results.map(async hit=>(await hit.data()).url))});
   const indexedPaths=new Set(indexed.map(url=>new URL(url,host).pathname.replace(/index\.html$/,'')));
   for(const route of [...coverage.deferred.map(s=>'/'+s+'/'),...coverage.plannedHubs,'/journal/'])assert.ok(!indexedPaths.has(route),'Empty/planned route in production search: '+route);
   for(const route of [...coverage.activeHubs,'/tools/interest-calculator/','/tools/msme-interest-calculator/'])assert.ok(indexedPaths.has(route),'Expected useful route absent from production search: '+route);
   if(realArticle)assert.ok(indexedPaths.has(realArticle.route),'Real reviewed article missing from production Pagefind');
   console.log('Production Pagefind membership passed: '+indexedPaths.size+' indexed routes; empty hubs and sections excluded, useful tools retained.');
  }
  if(realArticle){
   await checkPublicArticleTypography(page,host);
   await checkEditorialTypography(browser);
   const citationRoute='/education/msme-delayed-payment-eligibility/';
   // 683 CSS px also exercises the reflow width corresponding to 200% of 1366 px; actual browser zoom proof is separate.
   for(const width of [390,683,768,1024,1366]){
    await page.setViewportSize({width,height:844});await page.goto(host+citationRoute);
    assert.equal(await page.locator('#source-title').textContent(),'Notes and References');
    assert.equal(await page.locator('#sources-and-authorities').count(),1);
    assert.equal(await page.locator('.article-toc a[href="#sources"]').count(),1);
    assert.equal(await page.locator('.article-toc a[href="#sources-and-authorities"]').count(),0);
    assert.equal(await page.locator('#sources .rr-citation-label').count(),16);
    assert.equal(await page.locator('#sources .rr-citation-source').count(),26);
    assert.ok(await page.locator('#sources .rr-citation-group, #sources .rr-citation-source').evaluateAll(els=>els.every(e=>getComputedStyle(e).listStyleType==='none')));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.ok(await page.locator('#sources .rr-citation-group').evaluateAll(els=>els.every(e=>e.getBoundingClientRect().right<=innerWidth+1)));
    const shot=await page.locator('#citation-6').screenshot();assert.ok(shot.length>100);
   }
   await page.goto(host+citationRoute+'#sources-and-authorities');assert.equal(new URL(page.url()).hash,'#sources-and-authorities');
   const refLink=page.locator('#citation-6 a').first();await refLink.focus();assert.ok(await refLink.evaluate(e=>document.activeElement===e));
   await page.emulateMedia({media:'print'});
   assert.ok(await page.locator('#sources .rr-citation-group').evaluateAll(els=>els.every(e=>['avoid','avoid-page'].includes(getComputedStyle(e).breakInside))));
   assert.ok(await page.locator('#sources .rr-citation-label').evaluateAll(els=>els.every(e=>getComputedStyle(e).display==='block'&&['avoid','avoid-page'].includes(getComputedStyle(e).breakAfter))));
   assert.ok((await page.pdf({format:'A4'})).subarray(0,4).equals(Buffer.from('%PDF')));await page.emulateMedia({media:'screen'});
   for(const slug of ['msme-delayed-payments-remedies','msmed-act-section-15','msmed-act-section-16']){
    await page.goto(host+'/education/'+slug+'/');assert.notEqual(await page.locator('#sources > ol > li').first().evaluate(e=>getComputedStyle(e).listStyleType),'none');
   }
   console.log('RR-CITE grouped responsive marker and print smoke checks passed.');
   const {route,title,featured,thumbnail,alt,links}=realArticle;
   const errors=[];const onError=err=>errors.push(err.message);
   page.on('pageerror',onError);
   try{
    for(const width of [390,768,1024,1366]){
     await page.setViewportSize({width,height:844});
     assert.equal((await page.goto(host+route)).status(),200);
     assert.equal(await page.locator('.article-header h1').innerText(),title);
     const hero=page.locator('.article-featured-image img');
     await hero.waitFor({state:'visible'});await hero.evaluate(img=>img.decode());
     assert.equal(await hero.getAttribute('src'),featured.src);assert.equal(await hero.getAttribute('alt'),alt);
     const geometry=await hero.evaluate(img=>({w:img.naturalWidth,h:img.naturalHeight,fit:getComputedStyle(img).objectFit,inside:img.getBoundingClientRect().left>=0&&img.getBoundingClientRect().right<=innerWidth+1}));
     assert.deepEqual(geometry,{w:featured.width,h:featured.height,fit:'contain',inside:true});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Section 16 overflow at '+width);
     assert.ok(await page.locator('#sources').isVisible());
     for(const href of links)assert.ok(await page.locator('.article-body a[href="'+href+'"]').count()>0);
     await page.goto(host+'/education/');
     const card=page.locator('.publication-card').filter({has:page.locator('h3 a[href="'+route+'"]')});
     assert.equal(await card.count(),1);
     const thumb=card.locator('.publication-thumbnail img');await thumb.scrollIntoViewIfNeeded();await thumb.evaluate(img=>img.decode());
     assert.equal(await thumb.getAttribute('src'),thumbnail.src);
     const tg=await thumb.evaluate(img=>({w:img.naturalWidth,h:img.naturalHeight,fit:getComputedStyle(img).objectFit,inside:img.getBoundingClientRect().left>=0&&img.getBoundingClientRect().right<=innerWidth+1}));
     assert.deepEqual(tg,{w:thumbnail.width,h:thumbnail.height,fit:'contain',inside:true});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Education listing overflow at '+width);
    }
    for(const href of links)assert.equal((await page.goto(host+href)).status(),200);
    await page.goto(host+'/search/?q='+encodeURIComponent('MSME Delayed Payment Interest'));
    await page.locator('#search-results a[href="'+route+'"]').first().waitFor({timeout:30000});
    assert.deepEqual(errors,[],'Section 16 browser errors');
   }finally{page.off('pageerror',onError);}
   console.log('Section 16 exact browser checks passed: 390/768/1024/1366px; hero and thumbnail decoding, geometry, links, Pagefind membership and search query.');
  }
  const activeRoutes=launch?coverage.active.map(s=>'/'+s+'/'):['/news/','/judgments/','/bare-acts/','/procedures/','/areas-of-law/','/research/','/education/','/institutions/','/tools/'];
  const clickRoute=launch?'/tools/':'/judgments/';
  if(!navigationOnly){
  await page.goto(host+'/research/rr-test-noindex/');
  assert.equal(await page.locator('.rr-note-marker a').count(),2);
  await page.locator('.rr-note-marker a').first().click();assert.match(new URL(page.url()).hash,/rr-note-rr-test-noindex-first/);
  await page.locator('#rr-note-rr-test-noindex-first .rr-note-return').click();assert.match(new URL(page.url()).hash,/rr-ref-rr-test-noindex-first/);
  await page.emulateMedia({media:'print'});assert.equal(await page.locator('.rr-note-return').first().isVisible(),false);assert.ok((await page.pdf({format:'A4'})).length>100);await page.emulateMedia({media:'screen'});
  await page.goto(host+'/search/?q='+encodeURIComponent('RR TEST REVISED TEXT')+'&type=Provision&subject='+encodeURIComponent('MSME law'));
  await page.locator('#search-results a[href="/bare-acts/acts/rr-test-act/provisions/section-1/"]').waitFor({timeout:30000});
  assert.equal(await page.locator('#search-results a').count(),1);
  await page.goto(host+'/search/?q='+encodeURIComponent('RR TEST ARTICLE')+'&type='+encodeURIComponent('Research & analysis'));
  await page.locator('#search-results a[href="/research/rr-test-article/"]').waitFor({timeout:30000});
  await page.goto(host+'/search/?q='+encodeURIComponent('rrhiddenquartzxylophone'));
  await page.waitForFunction(()=>{const t=document.querySelector('#search-status')?.textContent??'';return t.startsWith('No matching results')||/^\d+ results?/.test(t)||t.startsWith('Unable')||t.startsWith('Search is unavailable')});
  const searchStatus=await page.locator('#search-status').innerText();
  assert.ok(!searchStatus.startsWith('Unable')&&!searchStatus.startsWith('Search is unavailable'),searchStatus);
  // Check actual index membership instead of assuming unmatched queries never yield other results.
  const indexed=await page.evaluate(async()=>{
   const pf=await import('/pagefind/pagefind.js');
   const result=await pf.search(null);
   return Promise.all(result.results.map(async hit=>{const data=await hit.data();return {url:data.url,content:data.content,excerpt:data.excerpt,title:data.meta?.title}}));
  });
  assert.ok(indexed.length>0,'The index must contain reviewed content');
  assert.ok(indexed.some(hit=>hit.url.includes('/research/rr-test-article/')),'Reviewed fixture missing from index');
  for(const hit of indexed){
   assert.ok(!hit.url.includes('rr-test-hidden'),'Draft route present in index');
   assert.doesNotMatch([hit.content,hit.excerpt,hit.title].join(' '),/rrhiddenquartzxylophone|RR TEST HIDDEN DRAFT/i);
  }
  assert.equal(await page.locator('#search-results a[href*="rr-test-hidden"]').count(),0);
  console.log('Draft query status: '+searchStatus+'; checked '+indexed.length+' indexed pages for draft leakage.');
  // Real image loading and responsive geometry, not just markup assertions.
  for(const width of [390,768,1366]){
   await page.setViewportSize({width,height:844});
   await page.goto(host+'/research/rr-test-article/');
   const hero=page.locator('.article-featured-image img');
   await hero.waitFor({state:'visible'});
   await hero.evaluate(img=>img.decode());
   const heroGeometry=await hero.evaluate(img=>({naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,width:img.getBoundingClientRect().width,height:img.getBoundingClientRect().height,fit:getComputedStyle(img).objectFit,inside:img.getBoundingClientRect().left>=0&&img.getBoundingClientRect().right<=innerWidth+1}));
   assert.equal(heroGeometry.naturalWidth,960);assert.equal(heroGeometry.naturalHeight,540);
   assert.ok(heroGeometry.inside&&heroGeometry.width>0&&heroGeometry.height>0&&heroGeometry.fit==='contain');
   const inline=page.locator('.article-body > figure.article-inline-image img');
   assert.equal(await inline.count(),2);
   for(const img of await inline.all()){
    await img.scrollIntoViewIfNeeded();await img.evaluate(el=>el.decode());
    const geometry=await img.evaluate(el=>({naturalWidth:el.naturalWidth,naturalHeight:el.naturalHeight,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,fit:getComputedStyle(el).objectFit,inside:el.getBoundingClientRect().left>=0&&el.getBoundingClientRect().right<=innerWidth+1}));
    assert.equal(geometry.naturalWidth,960);assert.equal(geometry.naturalHeight,540);
    assert.ok(geometry.inside&&geometry.width>0&&geometry.height>0&&geometry.fit==='contain');
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Article overflow at '+width);
   await page.goto(host+'/research/');
   const card=page.locator('.publication-card').filter({has:page.locator('h3 a[href="/research/rr-test-article/"]')});
   const thumb=card.locator('.publication-thumbnail img');
   await thumb.scrollIntoViewIfNeeded();await thumb.evaluate(img=>img.decode());
   const thumbnailGeometry=await thumb.evaluate(img=>({naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,fit:getComputedStyle(img).objectFit,inside:img.getBoundingClientRect().left>=0&&img.getBoundingClientRect().right<=innerWidth+1}));
   assert.equal(thumbnailGeometry.naturalWidth,480);assert.equal(thumbnailGeometry.naturalHeight,270);
   assert.ok(thumbnailGeometry.inside&&thumbnailGeometry.fit==='contain');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Publication listing overflow at '+width);
  }
  const missing=await page.goto(host+'/research/rr-test-hidden/');
  assert.equal(missing.status(),404);
  }
  for(const width of [390,768,1024,1180]){
   await page.setViewportSize({width,height:844});
   await page.goto(host+'/');
   const toggle=page.locator('.mobile-menu-toggle');
   const drawer=page.locator('#rr-mobile-menu');
   await toggle.waitFor({state:'visible'});
   assert.ok(!(await page.locator('.editorial-nav').isVisible()),'Desktop nav visible at '+width);
   assert.ok(await page.locator('.mobile-search-link').isVisible());
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Homepage overflow at '+width);
   await toggle.click();
   await drawer.waitFor({state:'visible'});
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');
   assert.ok(await drawer.locator('a[href="'+clickRoute+'"]').isVisible());
   const journal=drawer.locator('a[href="/journal/"]');
   assert.equal(await journal.count(),launch?0:1);
   if(!launch)assert.ok(await journal.isVisible());
   for(const route of [...activeRoutes,'/search/','/about/','/editorial-policy/'])assert.ok(await drawer.locator('a[href="'+route+'"]').isVisible(),'Mobile link missing: '+route);
   if(launch){for(const slug of coverage.deferred)assert.equal(await drawer.locator('a[href="/'+slug+'/"]').count(),0);assert.ok(await drawer.locator('a[href="/areas-of-law/#planned-coverage"]').isVisible());}
   if(accountHref){const account=drawer.locator('a[href="'+accountHref+'"]');assert.equal(await account.count(),launch?0:1);if(!launch)assert.ok(await account.isVisible());}
   assert.ok(await page.evaluate(()=>document.documentElement.classList.contains('rr-menu-open')));
   await page.keyboard.press('Escape');
   await drawer.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.querySelector('.mobile-menu-toggle')?.getAttribute('aria-expanded')==='false'&&!document.documentElement.classList.contains('rr-menu-open'));
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert.ok(await toggle.evaluate(el=>document.activeElement===el));
   await toggle.click();
   await drawer.locator('.mobile-menu-close').click();
   await drawer.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.querySelector('.mobile-menu-toggle')?.getAttribute('aria-expanded')==='false');
   await toggle.click();
   await drawer.locator('a[href="'+clickRoute+'"]').click();
   await page.waitForURL('**'+clickRoute);
   await page.locator('.mobile-menu-toggle').click();
   assert.equal(await page.locator('#rr-mobile-menu a[href="'+clickRoute+'"]').getAttribute('aria-current'),'page');
   await page.setViewportSize({width:1366,height:900});
   await page.locator('#rr-mobile-menu').waitFor({state:'hidden'});
   assert.ok(await page.locator('.editorial-nav').isVisible());
   assert.ok(!(await page.locator('.mobile-menu-toggle').isVisible()));
   await page.waitForFunction(()=>!document.documentElement.classList.contains('rr-menu-open'));
   const desktop=page.locator('.editorial-nav');
   await desktop.locator('.nav-more summary').click();
   const journalDesktop=desktop.locator('a[href="/journal/"]');
   assert.equal(await journalDesktop.count(),launch?0:1);
   if(!launch)assert.ok(await journalDesktop.isVisible());
   for(const route of activeRoutes)assert.ok(await desktop.locator('a[href="'+route+'"]').isVisible());
   if(launch){for(const slug of coverage.deferred)assert.equal(await desktop.locator('a[href="/'+slug+'/"]').count(),0);assert.ok(await desktop.locator('a[href="/areas-of-law/#planned-coverage"]').isVisible());}
   assert.ok(await desktop.locator('a[href="/search/"]').isVisible());
   if(accountHref){const account=page.locator('.utility-bar a[href="'+accountHref+'"]');assert.equal(await account.count(),launch?0:1);if(!launch)assert.ok(await account.isVisible());}
   assert.equal(await page.locator('.site-footer a[href="/journal/"]').count(),launch?0:1);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(host+'/');
  await page.locator('.mobile-menu-toggle').click();
  await page.locator('#rr-mobile-menu').waitFor({state:'visible'});
  await page.mouse.click(385,400);
  await page.locator('#rr-mobile-menu').waitFor({state:'hidden'});
  assert.equal(await page.locator('.journal-feature').count(),launch?0:1);
  if(launch){
   await page.goto(host+'/areas-of-law/#planned-coverage');
   assert.ok(await page.locator('#planned-coverage').isVisible());
   for(const route of [...coverage.deferred.map(s=>'/'+s+'/'),...coverage.plannedHubs]){
    assert.equal((await page.goto(host+route)).status(),200,'Preserved planned route: '+route);
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex, follow');
   }
  }
  const directJournal=await page.goto(host+'/journal/');
  assert.equal(directJournal.status(),200);
  assert.equal(await page.locator('h1').innerText(),'Journal');
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex, follow');
  console.log('Responsive navigation policy passed: '+(launch?'indexing-enabled':'preview')+'; desktop More, mobile drawer, account visibility, footer, homepage and direct journal route.');
  // Exercise all static trust routes on actual rendered pages; isolate any unexpected network request.
  const policyRoutes=[...new Set(trustLinks.map(link=>link.href.split('#')[0]))];
  const policyExternal=[];
  const guard=async route=>{if(new URL(route.request().url()).origin!==host){policyExternal.push(route.request().url());await route.abort();}else await route.continue();};
  const errors=[];const onError=error=>errors.push(error.message);
  page.on('pageerror',onError);await page.route('**/*',guard);
  try{
   for(const width of [390,768,1024,1366]){
    await page.setViewportSize({width,height:844});
    for(const route of policyRoutes){
     assert.equal((await page.goto(host+route)).status(),200,'Policy route '+route);
     assert.equal(await page.locator('main h1').count(),1);
     assert.ok(await page.locator('main h1').isVisible());
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Policy overflow '+route+' at '+width);
     assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),launch?'index, follow, max-image-preview:large':'noindex, follow');
     assert.equal(await page.locator('main form').count(),0,'D2 disabled');
     for(const link of trustLinks){const item=page.locator('.site-footer a[href="'+link.href+'"]');assert.equal(await item.count(),1);assert.ok(await item.isVisible());}
    }
   }
   await page.goto(host+'/contact/');
   assert.ok(await page.locator('main a[href="mailto:'+publisher.email+'"]').isVisible());
   await page.locator('.site-footer a[href="/editorial-policy/#corrections"]').click();
   await page.waitForURL('**/editorial-policy/#corrections');
   assert.ok(await page.locator('#corrections').isVisible());
   assert.deepEqual(policyExternal,[],'Unexpected external request on built trust routes');
   assert.deepEqual(errors,[],'Trust-page browser errors');
  }finally{await page.unroute('**/*',guard);page.off('pageerror',onError);}
  console.log('Trust policy browser checks passed: '+policyRoutes.length+' routes at 390/768/1024/1366px; footer links, correction anchor, mailto, robots, no forms or external requests in local build.');
  for(const width of [390,768,1024,1366]){
   await page.setViewportSize({width,height:844});
   assert.equal((await page.goto(host+'/tools/msme-interest-calculator/')).status(),200);
   assert.ok(await page.locator('[data-msme-locked]').isVisible());
   assert.match(await page.locator('[data-msme-locked]').innerText(),/currently unavailable/);
   assert.equal(await page.locator('main form, #msme-form, #msme-result, #msme-csv, #invoice-template').count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Locked MSME page overflow');
  }
  await page.goto(host+'/tools/');
  assert.match(await page.locator('main a[href="/tools/msme-interest-calculator/"]').innerText(),/Premium.*coming soon/i);
  await page.goto(host+'/tools/rbi-bank-rates/');
  assert.match(await page.locator('main a[href="/tools/msme-interest-calculator/"]').innerText(),/premium coming soon/i);
  await page.goto(host+'/search/');
  const lockedHits=await page.evaluate(async()=>{const pf=await import('/pagefind/pagefind.js');const result=await pf.search(null);const data=await Promise.all(result.results.map(hit=>hit.data()));return data.filter(x=>new URL(x.url,location.origin).pathname.replace(/index\.html$/,'')==='/tools/msme-interest-calculator/').map(x=>[x.meta?.title,x.content,x.excerpt].join(' '));});
  assert.equal(lockedHits.length,1,'Locked page should retain one discoverable Pagefind record');
  assert.match(lockedHits[0],/premium coming soon/i);
  assert.doesNotMatch(lockedHits[0],/Enter calculation details|Download calculation CSV/);
  console.log('MSME locked-route browser and Pagefind checks passed (390/768/1024/1366px).');
  if(navigationOnly)return;
  await page.goto(host+'/bare-acts/acts/rr-test-act/');
  await page.locator('[data-provision-search]').waitFor({state:'visible'});
  await page.locator('[data-provision-search]').fill('missing nonsense');
  assert.equal(await page.locator('[data-provision-row]:visible').count(),0);
  await page.locator('[data-directory-clear]').click();
  assert.equal(await page.locator('[data-provision-row]:visible').count(),1);
  await page.locator('[data-instrument-jurisdiction]').selectOption('TEST STATE');
  assert.equal(await page.locator('[data-instrument-row]:visible').count(),1);
  await page.goto(host+'/bare-acts/acts/rr-test-act/provisions/section-1/');
  await page.locator('[data-version-mode]').waitFor({state:'visible'});
  await page.locator('[data-version-mode]').selectOption('date');
  await page.locator('[data-reference-date]').fill('2018-12-31');
  assert.ok(await page.locator('#version-original').isVisible());
  assert.ok(!(await page.locator('#version-revised').isVisible()));
  await page.locator('[data-reference-date]').fill('2019-01-01');
  assert.ok(await page.locator('#version-revised').isVisible());
  await page.locator('[data-reference-date]').fill('2017-01-01');
  assert.match(await page.locator('[data-version-result]').innerText(),/No recorded version matches/);
  await page.locator('[data-version-mode]').selectOption('compare');
  assert.equal(await page.locator('[data-comparison] .rr-compare-column').count(),2);
  assert.match(await page.locator('[data-comparison]').innerText(),/RR TEST ORIGINAL TEXT/);
  assert.match(await page.locator('[data-comparison]').innerText(),/RR TEST REVISED TEXT/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile statutory comparison overflow');
  await page.locator('[data-compare-right]').selectOption('original');
  assert.match(await page.locator('[data-version-result]').innerText(),/different versions/);
  assert.ok((await page.goto(host+'/bare-acts/acts/msmed-act-2006/')).status()===404);
  console.log('Statutory reader and draft exclusion browser tests passed.');
  console.log('Responsive navigation tests passed: phone, tablets, desktop, menu links, Escape, close, backdrop and resizing.');

  await page.goto(host+'/tools/');
  await page.locator('a[href="/tools/interest-calculator/"]').click();
  await page.locator('#interest-form').waitFor({state:'visible'});
  await page.locator('[name="start"]').fill('2025-01-01');
  await page.locator('[name="end"]').fill('2026-01-01');
  await page.locator('#interest-form button[type="submit"]').click();
  assert.equal(await page.locator('#total-amount').innerText(),'₹1,12,000.00');
  await page.locator('[name="method"][value="compound"]').check();
  assert.ok(await page.locator('#frequency-field').isVisible());
  assert.ok(!(await page.locator('#interest-result').isVisible()));
  await page.locator('#interest-form button[type="submit"]').click();
  assert.equal(await page.locator('#total-amount').innerText(),'₹1,12,682.50');
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download-result').click()]);
  assert.equal(download.suggestedFilename(),'rule-and-ratio-interest-estimate.txt');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile calculator overflow');
  await page.locator('[name="end"]').fill('2024-01-01');
  await page.locator('#interest-form button[type="submit"]').click();
  assert.match(await page.locator('#interest-status').innerText(),/must not precede/);
  assert.ok(!(await page.locator('#interest-result').isVisible()));
  console.log('Interest calculator browser checks passed.');
  await page.goto(host+'/tools/');
  await page.locator('a[href="/tools/date-calculator/"]').click();
  await page.locator('#date-tool-form').waitFor({state:'visible'});
  await page.locator('#date-tool-form [name="start"]').fill('2024-02-28');
  await page.locator('#date-tool-form [name="end"]').fill('2024-03-01');
  await page.locator('#date-tool-form button[type="submit"]').click();
  assert.equal(await page.locator('#date-tool-main').innerText(),'2 days');
  assert.match(await page.locator('#date-tool-details').innerText(),/3 days/);
  await page.locator('#date-tool-form [name="mode"]').selectOption('add');
  assert.ok(!(await page.locator('#date-tool-result').isVisible()));
  await page.locator('#date-tool-form [name="start"]').fill('2025-01-31');
  await page.locator('#date-tool-form [name="months"]').fill('1');
  await page.locator('#date-tool-form button[type="submit"]').click();
  assert.equal(await page.locator('#date-tool-main').innerText(),'28 Feb 2025');
  const [dateDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#date-tool-download').click()]);
  assert.equal(dateDownload.suggestedFilename(),'rule-and-ratio-date-calculation.txt');
  await page.locator('#date-tool-form [name="mode"]').selectOption('subtract');
  await page.locator('#date-tool-form [name="start"]').fill('2024-03-31');
  await page.locator('#date-tool-form button[type="submit"]').click();
  assert.equal(await page.locator('#date-tool-main').innerText(),'29 Feb 2024');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Date calculator overflow');
  console.log('Date calculator browser checks passed.');
  await page.goto(host+'/tools/limitation-calculator/');
  await page.locator('#limitation-form').waitFor({state:'visible'});
  await page.locator('#limitation-form [name="preset"]').selectOption('116b');
  await page.locator('#limitation-form [name="trigger"]').fill('2025-01-01');
  await page.locator('#limitation-form input[type="checkbox"]').check();
  await page.locator('#limitation-form button[type="submit"]').click();
  assert.equal(await page.locator('#limitation-deadline').innerText(),'2025-01-31');
  await page.locator('#limitation-form [name="excluded"]').fill('2');
  await page.locator('#limitation-form [name="exclusionBasis"]').fill('Synthetic test');
  await page.locator('#limitation-form [name="closureDate"]').fill('2025-02-02');
  await page.locator('#limitation-form [name="reopening"]').fill('2025-02-03');
  await page.locator('#limitation-form [name="closureBasis"]').fill('Synthetic closure');
  await page.locator('#limitation-form button[type="submit"]').click();
  assert.equal(await page.locator('#limitation-deadline').innerText(),'2025-02-03');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Limitation calculator overflow');
  console.log('Limitation calculator browser checks passed.');
  await page.goto(host+'/tools/section-34-calculator/');
  await page.locator('#s34-form').waitFor({state:'visible'});
  await page.locator('#s34-form [name="receipt"]').fill('2025-01-31');
  await page.locator('#s34-form input[type="checkbox"]:not([name])').check();
  await page.locator('#s34-form button[type="submit"]').click();
  assert.equal(await page.locator('#s34-ordinary').innerText(),'2025-04-30');
  assert.equal(await page.locator('#s34-outer').innerText(),'2025-05-30');
  await page.locator('#s34-form [name="mode"]').selectOption('section33');
  await page.locator('#s34-form [name="requestDate"]').fill('2025-02-10');
  await page.locator('#s34-form [name="disposal"]').fill('2025-03-05');
  await page.locator('#s34-form [name="formal"]').check();
  await page.locator('#s34-form [name="notice"]').check();
  await page.locator('#s34-form button[type="submit"]').click();
  assert.equal(await page.locator('#s34-ordinary').innerText(),'2025-06-05');
  assert.equal(await page.locator('#s34-outer').innerText(),'2025-07-05');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Section 34 calculator overflow');
  console.log('Section 34 calculator browser checks passed.');
  await page.goto(host+'/tools/legal-maxims/');
  await page.locator('#maxim-filters').waitFor({state:'visible'});
  await page.locator('#maxim-filters [name="query"]').fill('hear the other side');
  assert.equal(await page.locator('.maxim-entry:visible').count(),1);
  await page.locator('.maxim-entry:visible a').click();
  assert.match(await page.locator('h1').innerText(),/Audi alteram partem/);
  assert.ok(await page.locator('a[href="/tools/legal-maxims/nemo-judex-in-causa-sua/"]').isVisible());
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex, follow');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Maxim page overflow');
  console.log('Legal maxim dictionary browser checks passed.');
  await page.goto(host+'/tools/legal-terms/');
  await page.locator('#maxim-filters').waitFor({state:'visible'});
  await page.locator('#maxim-filters [name="query"]').fill('FIR');
  await page.locator('#maxim-filters [name="category"]').selectOption('Criminal procedure');
  await page.locator('#maxim-filters [name="letter"]').selectOption('F');
  assert.equal(await page.locator('.maxim-entry:visible').count(),1);
  await page.locator('.maxim-entry:visible a').click();
  assert.match(await page.locator('h1').innerText(),/First information report/);
  assert.ok(await page.locator('a[href="/tools/legal-terms/cognizable-offence/"]').isVisible());
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex, follow');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Terminology page overflow');
  console.log('Legal terminology dictionary browser checks passed.');
  await page.goto(host+'/tools/ipc-bns/');
  await page.locator('#comparison-filters').waitFor({state:'visible'});
  await page.locator('#comparison-filters [name="side"]').selectOption('old');
  await page.locator('#comparison-filters [name="query"]').fill('420');
  assert.equal(await page.locator('[data-record]:visible').count(),1);
  await page.locator('#comparison-filters [name="side"]').selectOption('new');
  await page.locator('#comparison-filters [name="query"]').fill('318(4)');
  assert.equal(await page.locator('[data-record]:visible').count(),1);
  await page.locator('[data-record]:visible a').click();
  assert.equal(await page.locator('h1').innerText(),'Cheating');
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex, follow');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Comparison detail overflow');
  console.log('IPC–BNS comparison browser checks passed.');
  await page.goto(host+'/tools/crpc-bnss/');
  await page.locator('#comparison-filters').waitFor({state:'visible'});
  await page.locator('#comparison-filters [name="query"]').fill('CrPC 482');
  assert.equal(await page.locator('[data-record]:visible').count(),1);
  assert.match(await page.locator('[data-record]:visible').innerText(),/Inherent powers/);
  await page.locator('#comparison-filters [name="query"]').fill('BNSS 482');
  assert.equal(await page.locator('[data-record]:visible').count(),1);
  await page.locator('[data-record]:visible a').click();
  assert.equal(await page.locator('h1').innerText(),'Anticipatory bail');
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex, follow');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'BNSS comparison overflow');
  console.log('CrPC–BNSS comparison browser checks passed.');
  await page.goto(host+'/tools/iea-bsa/');
  await page.locator('#comparison-filters').waitFor({state:'visible'});
  await page.locator('#comparison-filters [name="query"]').fill('IEA 65B');
  assert.equal(await page.locator('[data-record]:visible').count(),1);
  await page.locator('#comparison-filters [name="query"]').fill('BSA 63(4)');
  assert.equal(await page.locator('[data-record]:visible').count(),1);
  await page.locator('[data-record]:visible a').click();
  assert.equal(await page.locator('h1').innerText(),'Electronic record admissibility and certificate');
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex, follow');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Evidence comparison overflow');
  console.log('IEA–BSA comparison browser checks passed.');
  await page.goto(host+'/tools/court-fee-calculator/');
  await page.locator('#fee-form').waitFor({state:'visible'});
  await page.locator('#fee-form input[type="checkbox"]').check();
  await page.locator('#fee-form button[type="submit"]').click();
  assert.equal(await page.locator('#fee-base').innerText(),'₹4,520.00');
  await page.locator('#fee-form [name="valuation"]').fill('2005000');
  await page.locator('#fee-form button[type="submit"]').click();
  assert.match(await page.locator('#fee-warning').innerText(),/₹2/);
  await page.locator('#fee-form [name="type"]').selectOption('writ226');
  await page.locator('#fee-form button[type="submit"]').click();
  assert.equal(await page.locator('#fee-base').innerText(),'₹250.00');
  const [feeDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#fee-download').click()]);
  assert.equal(feeDownload.suggestedFilename(),'rule-and-ratio-bihar-court-fee-estimate.txt');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Court fee calculator overflow');
  console.log('Bihar court fee calculator browser checks passed.');
  await page.goto(host+'/tools/stamp-duty-calculator/');
  await page.locator('#stamp-form').waitFor({state:'visible'});
  await page.locator('#stamp-form [name="transfer"]').selectOption('male-female');
  await page.locator('#stamp-form [name="consideration"]').fill('900000');
  await page.locator('#stamp-form [name="mvr"]').fill('1000000');
  await page.locator('#stamp-form [name="confirmed"]').check();
  await page.locator('#stamp-form button[type="submit"]').click();
  assert.equal(await page.locator('#stamp-total').innerText(),'₹85,000.00');
  await page.locator('#stamp-form [name="instrument"]').selectOption('gift');
  await page.locator('#stamp-form [name="transfer"]').selectOption('other');
  await page.locator('#stamp-form button[type="submit"]').click();
  assert.equal(await page.locator('#stamp-total').innerText(),'₹90,000.00');
  const [stampDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#stamp-download').click()]);
  assert.equal(stampDownload.suggestedFilename(),'rule-and-ratio-bihar-stamp-duty-estimate.txt');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Stamp duty calculator overflow');
  console.log('Bihar stamp duty calculator browser checks passed.');
  await page.goto(host+'/research/rr-test-article/');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile article overflow');
  console.log('Browser tests passed: provision full-text search, type/subject filters, draft exclusion, mobile layout overflow checks.');
 }finally{try{await browser?.close()}finally{await new Promise(resolve=>server.close(resolve))}}
}
