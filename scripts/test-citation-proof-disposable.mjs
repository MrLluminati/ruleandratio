import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync,rmSync,createReadStream,statSync,readdirSync} from 'node:fs';
import {join,resolve,sep,extname} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {parse,stringify} from 'yaml';
import {JSDOM} from 'jsdom';
import {citationPreview,createCMS} from './editorial-cms.mjs';
import {checkPublicArticleTypography,checkEditorialTypography} from './test-article-typography.mjs';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
const out='.rr-editorial/citation-proof';mkdirSync(out,{recursive:true});
const paths=['msme-delayed-payments-remedies.md','msmed/msmed-act-section-15.md','msmed/msmed-act-section-16.md','msmed/msme-delayed-payment-eligibility.md'];
const articles=paths.map((p,i)=>{const raw=readFileSync('src/content/articles/'+p,'utf8');const m=raw.match(/^---\r?\n([\s\S]*?)\r?\n---([\s\S]*)$/);return {data:parse(m[1]),body:m[2],raw,count:[14,7,17,26][i]}});
const result={checks:[],screenshots:[],pdfs:[],wordSpacing:[]};
const pass=(name,detail)=>{result.checks.push({name,detail});console.log('RR-CITE PROOF PASS '+name+' '+JSON.stringify(detail))};
const launch=()=>assert.equal(spawnSync('npm',['run','build'],{stdio:'inherit',env:{...process.env,PUBLIC_RR_INDEXING:'true',PUBLIC_RR_SITE_URL:'https://example.invalid',PUBLIC_RR_ACCOUNT_LINKS:'false',PUBLIC_RR_ACCOUNT_ORIGIN:''}}).status,0);
const route=d=>'/education/'+d.slug+'/';
const fixture='src/content/articles/rr-cite-disposable-proof.md';
const data={title:'RR-CITE synthetic scholarly proof',description:'Synthetic fixture only; not legal advice or a publication.',slug:'rr-cite-disposable-proof',type:'research',areas:['msme-law'],jurisdiction:'TEST ONLY',author:'Synthetic test author',reviewer:'Synthetic test reviewer',publishedAt:'2020-01-02',reviewedAt:'2020-01-02',draft:false,seo:{noindex:true},citationStyle:'scholarly-v1',citationBibliography:true,sources:[{authorityId:'example-act',authorityType:'legislation',title:'Synthetic Act, 2020',url:'https://example.invalid/act',kind:'primary',pinpoint:'Sections 1–2',citationData:{year:2020,jurisdiction:'India',actNumber:'1 of 2020'}},{authorityId:'example-case',authorityType:'judgment',title:'Synthetic case v. Test',url:'https://example.invalid/case',kind:'secondary',pinpoint:'Para 3',citationData:{citation:'TEST 2020 1',shortTitle:'Synthetic case'}}],notes:[{id:'later',uses:[{authorityId:'example-case',locator:{type:'paragraph',value:'5'}}]},{id:'first',uses:[{authorityId:'example-act',locator:{type:'section',value:'1'}},{authorityId:'example-case',locator:{type:'paragraph',value:'3'}}]}]};
const body='## Test chapter\n\nFirst proposition. [^first]\n\nLater proposition. [^later]\n\nLegal report year [2025] 1 SCR 610. Code example: '+String.fromCharCode(96)+'[^literal]'+String.fromCharCode(96)+'.\n';
const hostRoot=resolve('dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.webp':'image/webp','.svg':'image/svg+xml','.xml':'application/xml'};
let server,browser;
const html=(path)=>JSDOM.fragment(readFileSync(join('dist',path,'index.html'),'utf8'));
const capture=async(page,locator,name)=>{await locator.screenshot({path:join(out,name),animations:'disabled'});result.screenshots.push(name)};
const print=async(page,name)=>{await page.emulateMedia({media:'print'});assert.equal(await page.locator('.site-header').isVisible(),false);assert.equal(await page.locator('.site-footer').isVisible(),false);assert.equal(await page.locator('.article-toc').isVisible(),false);assert.ok(await page.locator('.rr-print-url').first().isVisible());await page.pdf({path:join(out,name),format:'A4',preferCSSPageSize:true,printBackground:false});result.pdfs.push(name);await page.emulateMedia({media:'screen'})};
try{
 launch();
 const countHtml=p=>readdirSync(p,{withFileTypes:true}).reduce((n,e)=>n+(e.isDirectory()?countHtml(join(p,e.name)):e.name.endsWith('.html')?1:0),0);
 const sitemap=readFileSync('dist/sitemap.xml','utf8'),rss=readFileSync('dist/rss.xml','utf8'),llms=readFileSync('dist/llms.txt','utf8');
 assert.equal(countHtml('dist'),190);assert.equal((sitemap.match(/<loc>/g)||[]).length,18);assert.equal((rss.match(/<item>/g)||[]).length,4);
 for(const {data:d,count} of articles){
  const f=html(route(d)),sel=d.citationStyle==='grouped'?'#sources .rr-citation-source':'#sources > ol > li';
  const rows=[...f.querySelectorAll(sel)];assert.equal(rows.length,count);
  assert.deepEqual(rows.map(e=>e.querySelector('a').getAttribute('href')),d.sources.map(s=>s.url));
  assert.deepEqual(rows.map(e=>e.querySelector('a').textContent),d.sources.map(s=>s.citationDetails?.caseName?s.citationDetails.caseName+s.title.slice(s.citationDetails.caseLabel.length):s.title));
  assert.deepEqual(rows.map(e=>e.querySelector('.pinpoint')?.textContent??''),d.sources.map(s=>s.pinpoint??''));
  assert.deepEqual(rows.map(e=>e.querySelector('.source-kind').textContent),d.sources.map(s=>s.kind==='primary'?'Primary source':'Secondary source'));
  if(d.citationGroups){
   assert.equal(f.querySelectorAll('#sources').length,1);
   assert.equal(f.querySelector('#source-title').textContent,'Notes and References');
   assert.equal(f.querySelectorAll('#sources-and-authorities').length,1);
   assert.equal(f.querySelectorAll('.article-body #sources-and-authorities').length,0);
   assert.equal(f.querySelectorAll('.article-toc a[href="#sources"]').length,1);
   assert.equal(f.querySelectorAll('.article-toc a[href="#sources-and-authorities"]').length,0);
   assert.deepEqual(rows.map(e=>e.dataset.sourceId),d.sources.map(s=>s.sourceId));
   const groups=[...f.querySelectorAll('.rr-citation-group')];
   assert.deepEqual(groups.map(e=>e.querySelector('.rr-citation-label').textContent),Array.from({length:16},(_,i)=>'['+(i+1)+']'));
   assert.deepEqual(groups.map(e=>[...e.querySelectorAll('.rr-citation-source')].map(s=>s.dataset.sourceId)),d.citationGroups.map(g=>g.sourceIds));
   for(const gr of d.citationGroups)assert.equal(f.querySelector('#citation-'+gr.number+' .rr-group-qualifier')?.textContent??'',gr.qualifier??'');
   assert.equal(f.querySelectorAll('#citation-8 i,#citation-9 i').length,2);
   assert.match(f.querySelector('#citation-8').textContent,/\(2021\) 18 SCC 790/);
   assert.match(f.querySelector('#citation-8').textContent,/\[2021\] 3 SCR 1044/);
   assert.match(f.querySelector('#citation-9').textContent,/\(2023\) 6 SCC 401/);
   assert.match(f.querySelector('#citation-12').textContent,/25 February 2026/);
   assert.match(f.querySelector('#citation-12').textContent,/15 April 2026/);
   assert.equal(createHash('sha256').update(articles[3].body).digest('hex'),'ca0d3fd178feb38215690b82dfb91b151c0a34612cc3e3e39ea76e2f59bfdf99');
   pass('single canonical section, exact group order, legal citations and qualifications',16);
  }
  const url='https://example.invalid'+route(d);
  for(const s of [sitemap,rss,llms])assert.ok(s.includes(url));
  assert.equal(f.querySelector('link[rel="canonical"]')?.getAttribute('href'),url);
  pass('exact rendered references '+d.slug,count);
 }
 pass('clean production-mode discovery inventory',{html:190,sitemap:18,rss:4});
 server=createServer((req,res)=>{try{let p=resolve(hostRoot,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(p!==hostRoot&&!p.startsWith(hostRoot+sep))return res.writeHead(403).end();if(statSync(p).isDirectory())p=join(p,'index.html');res.writeHead(200,{'Content-Type':types[extname(p)]||'application/octet-stream','Content-Length':statSync(p).size});createReadStream(p).pipe(res)}catch{res.writeHead(404).end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const host='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{if(new URL(r.request().url()).origin!==host){requests.push(r.request().url());return r.abort()}return r.continue()});
 await checkPublicArticleTypography(page,host);
 await checkEditorialTypography(browser);
 pass('full candidate typography helpers: public and actual local editorial modes',true);
 // Measure same-line inter-word gaps within text nodes; cross-element gaps are not measured.
 // Gap ratios are descriptive, not a universal readability threshold.
 for(const a of articles){
  const slug=a.data.slug;await page.goto(host+route(a.data));
  for(const width of [320,390,640,641,768,1024,1366]){
   await page.setViewportSize({width,height:844});
   const stats=await page.locator('.rr-article-prose > p').evaluateAll(els=>{
    let gaps=[],worst={em:0,index:0},overflows=0;
    for(const [index,p] of els.entries()){
     const style=getComputedStyle(p),font=parseFloat(style.fontSize),box=p.getBoundingClientRect();
     if(p.scrollWidth>p.clientWidth+1)overflows++;
     const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
     while(w.nextNode()){
      const n=w.currentNode,m=[...n.textContent.matchAll(/\S+/g)],r=document.createRange();
      for(let i=1;i<m.length;i++){
       const a=m[i-1],b=m[i];
       r.setStart(n,a.index);r.setEnd(n,a.index+a[0].length);const ar=[...r.getClientRects()].at(-1);
       r.setStart(n,b.index);r.setEnd(n,b.index+b[0].length);const br=[...r.getClientRects()][0];
       if(ar&&br&&Math.abs(ar.top-br.top)<1&&br.left>=ar.right-.2){
        const em=Math.max(0,br.left-ar.right)/font;gaps.push(em);
        if(em>worst.em)worst={em,index};
       }
      }
     }
    }
    gaps.sort((a,b)=>a-b);return {paragraphs:els.length,gapCount:gaps.length,p95Em:gaps[Math.floor(.95*(gaps.length-1))]??0,maxEm:worst.em,worstParagraph:worst.index,overflows};
   });
   assert.ok(stats.gapCount>0);assert.equal(stats.overflows,0);
   result.wordSpacing.push({slug,width,...stats});
   if([320,390,768,1366].includes(width)){
    await capture(page,page.locator('.rr-article-prose > p').nth(stats.worstParagraph),'typography-'+slug+'-'+width+'.png');
   }
  }
  if(!a.data.citationGroups){
   await page.emulateMedia({media:'print'});
   await page.pdf({path:join(out,slug+'-a4.pdf'),format:'A4',preferCSSPageSize:true,printBackground:false});
   result.pdfs.push(slug+'-a4.pdf');await page.emulateMedia({media:'screen'});
  }
 }
 pass('word-spacing sample: all four articles at seven widths, no paragraph overflow',result.wordSpacing);
 // Retain actual local CMS article proof and edit preview screenshots from
 // an exact B01.02 copy in a temporary workspace; never save or approve.
 const cmsRoot=mkdtempSync(join(tmpdir(),'rr-fmt-proof-'));
 const cmsPath=join(cmsRoot,'src/content/articles/b0102.md');
 mkdirSync(join(cmsRoot,'src/content/articles'),{recursive:true});
 writeFileSync(cmsPath,articles[3].raw);
 const cms=createCMS(cmsRoot,0);let editor;
 try{
  const origin=await cms.start();editor=await browser.newPage({viewport:{width:1366,height:844}});
  await editor.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await editor.goto(origin);
  await editor.locator('#queue button').filter({hasText:articles[3].data.title}).click();
  const proof=editor.locator('#proofArticle .rr-article-prose > p');
  await proof.first().waitFor();
  for(const width of [390,1366]){
   await editor.setViewportSize({width,height:844});await editor.locator('[data-tab="proof"]').click();
   assert.ok(await proof.evaluateAll(els=>els.every(e=>getComputedStyle(e).textAlign==='justify')));
   await capture(editor,proof.first(),'editorial-proof-'+width+'.png');
   await editor.locator('[data-tab="edit"]').click();
   const raw=editor.locator('#rendered.rr-article-prose > p');
   assert.ok(await raw.evaluateAll(els=>els.length>0&&els.every(e=>getComputedStyle(e).textAlign==='justify')));
   await capture(editor,raw.first(),'editorial-preview-'+width+'.png');
  }
  assert.equal(readFileSync(cmsPath,'utf8'),articles[3].raw);
  pass('actual B01.02 local editorial screenshots and unchanged saved bytes',true);
 }finally{if(editor)await editor.close();if(cms.server.listening)await new Promise(r=>cms.server.close(r));rmSync(cmsRoot,{recursive:true,force:true})}
 await page.goto(host+'/search/');const indexed=await page.evaluate(async()=>{const pf=await import('/pagefind/pagefind.js');const r=await pf.search(null);return Promise.all(r.results.map(async x=>(await x.data()).url))});
 assert.equal(indexed.length,16);for(const a of articles)assert.ok(indexed.some(x=>new URL(x,host).pathname.replace(/index\.html$/,'')===route(a.data)));pass('exact Pagefind article membership',16);
 for(const [i,a] of articles.entries()){
  await page.goto(host+route(a.data));const source=page.locator('#sources');assert.ok(await source.isVisible());
  if(i<3){assert.notEqual(await source.locator('ol > li').first().evaluate(e=>getComputedStyle(e).listStyleType),'none');await capture(page,source.locator('ol > li').first(),'legacy-'+i+'.png')}
  else {
   for(const width of [320,390,683,768,1024,1366]){
    await page.setViewportSize({width,height:844});await page.goto(host+route(a.data));
    assert.equal(await source.locator('.rr-citation-label').count(),16);
    assert.equal(await source.locator('.rr-citation-source').count(),26);
    assert.ok(await source.locator('.rr-citation-group,.rr-citation-source').evaluateAll(els=>els.every(e=>getComputedStyle(e).listStyleType==='none'&&e.getBoundingClientRect().right<=innerWidth+1)));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.equal(await page.getByRole('heading',{name:'Notes and References',exact:true}).count(),1);
    assert.equal(await page.locator('.article-body h2').filter({hasText:/^Sources and authorities$/i}).count(),0);
    assert.equal(await page.locator('.article-toc a[href="#sources"]').count(),1);
    const group=page.locator('#citation-6');assert.equal(await group.locator('.rr-citation-label').innerText(),'[6]');assert.equal(await group.locator('.rr-citation-source').count(),3);await capture(page,group,'group-6-'+width+'.png');
   }
   await capture(page,source,'consolidated-desktop.png');
   await page.setViewportSize({width:390,height:844});await page.goto(host+route(a.data));await capture(page,source,'consolidated-mobile.png');
   await page.setViewportSize({width:1366,height:844});await page.goto(host+route(a.data)+'#sources-and-authorities');
   assert.equal(await page.locator('#sources-and-authorities').count(),1);assert.equal(new URL(page.url()).hash,'#sources-and-authorities');
   const alias=await page.locator('#sources-and-authorities').evaluate(e=>e.getBoundingClientRect().top);assert.ok(alias>=-8&&alias<innerHeightFallback(),'Old reference anchor did not scroll to consolidated references');
   function innerHeightFallback(){return 844}
   const g=page.locator('#citation-6 a').first();await g.focus();assert.ok(await g.evaluate(e=>document.activeElement===e));
   await page.keyboard.press('Tab');assert.ok(await page.locator('#citation-6 a').nth(1).evaluate(e=>document.activeElement===e));
   assert.ok(await source.locator('.rr-citation-source a').evaluateAll(links=>links.every(a=>a.textContent.trim().length>0)));
   await page.evaluate(()=>{document.documentElement.style.zoom='200%'});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await capture(page,page.locator('#citation-6'),'group-6-css-zoom-200.png');
   await page.evaluate(()=>{document.documentElement.style.zoom=''});
   pass('keyboard tab order, link labels, historical anchor and CSS zoom 200% (not native browser zoom)',true);
   assert.equal(await source.locator('.rr-citation-groups').getAttribute('role'),'list');
   const preview=citationPreview(a.data,a.body);assert.equal(preview.error,undefined);assert.equal(JSDOM.fragment(preview.references).querySelectorAll('.rr-citation-label').length,16);
   assert.equal(preview.heading,'Notes and References');
   assert.equal(JSDOM.fragment(preview.references).querySelector('.rr-citation-groups').outerHTML,html(route(a.data)).querySelector('.rr-citation-groups').outerHTML);
   await print(page,'b0102-a4.pdf');pass('consolidated responsive 6 widths, keyboard, semantic list, editorial renderer parity and print',true);
  }
 }
 assert.ok(!existsSync(fixture));writeFileSync(fixture,'---\n'+stringify(data)+'---\n'+body,{flag:'wx'});launch();
 const fixtureRoute='/research/'+data.slug+'/';
 await page.setViewportSize({width:390,height:844});await page.goto(host+fixtureRoute);
 const markers=page.locator('.rr-note-marker a');assert.deepEqual(await markers.allTextContents(),['1','2']);
 await markers.first().focus();assert.ok(await markers.first().evaluate(e=>document.activeElement===e));await page.keyboard.press('Enter');
 assert.equal(new URL(page.url()).hash,'#rr-note-'+data.slug+'-first');
 const back=page.locator('#rr-note-'+data.slug+'-first .rr-note-return');await back.click();assert.equal(new URL(page.url()).hash,'#rr-ref-'+data.slug+'-first');
 assert.equal(await markers.first().getAttribute('aria-label'),'Note 1');
 assert.match(await page.locator('.rr-citation-note').nth(1).innerText(),/\(n 1\), para 5/);
 assert.equal(await page.locator('.rr-citation-note').first().locator('.rr-note-use').count(),2);
 assert.equal(await page.locator('.rr-bibliography').count(),2);
 for(const width of [390,768,1024,1366]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await capture(page,page.locator('#sources'),'scholarly-'+width+'.png')}
 const prev=citationPreview(data,body);assert.equal(prev.error,undefined);
 assert.equal(JSDOM.fragment(prev.references).querySelector('.rr-citation-notes').outerHTML,html(fixtureRoute).querySelector('.rr-citation-notes').outerHTML);
 assert.ok(!readFileSync('dist/sitemap.xml','utf8').includes(fixtureRoute));
 assert.ok(!readFileSync('dist/rss.xml','utf8').includes(fixtureRoute));
 await page.emulateMedia({media:'print'});assert.equal(await back.isVisible(),false);await page.emulateMedia({media:'screen'});await print(page,'scholarly-a4.pdf');
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 pass('scholarly occurrence order, keyboard backlinks, multiple authorities, print, editor parity, noindex',true);
}finally{
 if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));if(existsSync(fixture))rmSync(fixture);
 writeFileSync(join(out,'proof.json'),JSON.stringify(result,null,2));
}
