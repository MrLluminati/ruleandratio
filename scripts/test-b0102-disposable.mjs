import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync,createReadStream,statSync} from 'node:fs';
import {resolve,join,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {parse} from 'yaml';
import {load} from './html-dom.mjs';
const source='src/content/articles/msmed/msme-delayed-payment-eligibility.md';
const raw=readFileSync(source);
const hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(hash(raw),'7822e3ef0958fe27e0e7304f3fcfd32ff4781ee9cb7d3fdce73def6ee258b9b0');
const d=parse(raw.toString().match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
assert.equal(d.sources.length,26);
const route='/education/'+d.slug+'/',origin='https://example.invalid',url=origin+route;
const links=['/education/msme-delayed-payments-remedies/','/education/msmed-act-section-15/','/education/msmed-act-section-16/'];
const out='.rr-editorial/b0102-evidence';mkdirSync(out,{recursive:true});
const result={sourceSha256:hash(raw),route,origin,checks:[],responsive:[],external:[]};
const record=(name,value)=>{result.checks.push({name,value});console.log('B01.02 PASS '+name+' '+JSON.stringify(value));};
const build=launch=>{const r=spawnSync('npm',['run','build'],{stdio:'inherit',env:{...process.env,PUBLIC_RR_INDEXING:launch?'true':'false',PUBLIC_RR_SITE_URL:launch?origin:'',PUBLIC_RR_ACCOUNT_LINKS:'false',PUBLIC_RR_ACCOUNT_ORIGIN:''}});assert.equal(r.status,0,'Build failed');};
const html=()=>load(readFileSync(join('dist',route,'index.html'),'utf8'));
const meta=($,name)=>$('meta[name="'+name+'"]').attr('content');
const og=($,name)=>$('meta[property="og:'+name+'"]').attr('content');
const checkMarkup=$=>{
 assert.equal($('h1').length,1);assert.equal($('.article-header h1').text(),d.title);
 assert.equal($('.article-header .intro').text(),d.description);
 assert.ok($('.byline').text().includes(d.reviewer));
 assert.deepEqual($('.article-header time').toArray().map(e=>$(e).attr('datetime')),[d.publishedAt,d.reviewedAt]);
 assert.equal($('.article-body h1').length,0);assert.equal($('.article-body table').length,2);
 assert.deepEqual($('.article-body table').toArray().map(t=>$(t).find('tbody tr').length),[3,5]);
 assert.deepEqual($('#sources ol li a').toArray().map(a=>$(a).attr('href')),d.sources.map(s=>s.url));
 const bodyUrls=$('.article-body a[href^="https://"]').toArray().map(e=>$(e).attr('href'));
 assert.deepEqual(new Set(bodyUrls),new Set(d.sources.map(s=>s.url)));
 assert.equal($('.article-body ol').eq(-1).children('li').length,16);
 for(const [i,s] of d.sources.entries()){
  const li=$('#sources ol li').eq(i);
  assert.equal(li.find('.source-kind').text(),s.kind==='primary'?'Primary source':'Secondary source');
  assert.equal(li.find('.pinpoint').text(),s.pinpoint);
 }
 for(const href of links){assert.ok($('.article-body a[href="'+href+'"]').length);assert.ok(existsSync(join('dist',href,'index.html')));}
 for(const a of $('.article-toc a').toArray()){const id=$(a).attr('href').slice(1);assert.ok($('[id]').toArray().some(e=>$(e).attr('id')===id),'Missing TOC target '+id);}
 const hero=$('.article-featured-image img');assert.equal(hero.attr('src'),d.featuredImage.featured.src);assert.equal(hero.attr('alt'),d.featuredImage.alt);assert.ok($('.article-featured-image .publication-image-credit').text().includes(d.featuredImage.credit));
 assert.ok($('.article-featured-image .publication-image-caption').text().includes(d.featuredImage.caption));
 for(const v of [d.featuredImage.featured,d.featuredImage.thumbnail])assert.equal(hash(readFileSync(join('dist',v.src))),v.sha256);
 record('markup, two tables, 16 groups, 26 source URLs and pinpoints, TOC, three internal targets, approved bytes',true);
};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.xml':'application/xml'};
let server,browser;
try{
 build(false);let $=html();checkMarkup($);
 assert.equal(meta($,'robots'),'noindex, follow');assert.equal($('link[rel=canonical]').length,0);assert.equal($('script[type="application/ld+json"]').length,0);
 for(const f of ['sitemap.xml','rss.xml','llms.txt'])assert.ok(!existsSync(join('dist',f)));
 record('preview noindex and no discovery feeds',true);
 build(true);$=html();checkMarkup($);
 assert.equal($('title').text(),d.seo.title+' | Rule & Ratio');assert.equal(meta($,'description'),d.seo.description);assert.equal(meta($,'robots'),'index, follow, max-image-preview:large');
 assert.equal($('link[rel=canonical]').attr('href'),url);assert.equal(og($,'url'),url);assert.equal(og($,'title'),d.seo.title+' | Rule & Ratio');assert.equal(og($,'description'),d.seo.description);assert.equal(og($,'type'),'article');
 const f=d.featuredImage.featured;
 for(const key of ['image','image:secure_url'])assert.equal(og($,key),origin+f.src);
 assert.equal(og($,'image:type'),'image/webp');assert.equal(og($,'image:width'),String(f.width));assert.equal(og($,'image:height'),String(f.height));assert.equal(og($,'image:alt'),d.featuredImage.alt);
 assert.equal(meta($,'twitter:image'),origin+f.src);assert.equal(meta($,'twitter:image:alt'),d.featuredImage.alt);assert.equal(meta($,'twitter:card'),'summary_large_image');
 const schemas=$('script[type="application/ld+json"]').toArray().map(e=>JSON.parse($(e).text()));
 const a=schemas.find(s=>s['@type']==='Article'),bc=schemas.find(s=>s['@type']==='BreadcrumbList');
 assert.equal(a.headline,d.title);assert.equal(a.url,url);assert.equal(a.mainEntityOfPage,url);assert.equal(a.datePublished,d.publishedAt);assert.equal(a.author.name,d.author);assert.equal(a.author['@type'],d.authorType);assert.equal(a.image.url,origin+f.src);assert.equal(a.image.width,f.width);assert.equal(a.image.height,f.height);assert.equal(a.image.caption,d.featuredImage.caption);assert.equal(a.image.creditText,d.featuredImage.credit);assert.equal(bc.itemListElement.at(-1).item,url);
 const sm=readFileSync('dist/sitemap.xml','utf8'),rss=readFileSync('dist/rss.xml','utf8'),llms=readFileSync('dist/llms.txt','utf8');
 assert.equal(sm.split('<loc>'+url+'</loc>').length,2);assert.equal(rss.split('<guid isPermaLink="true">'+url+'</guid>').length,2);assert.equal(llms.split(']('+url+')').length,2);
 const cat=JSON.parse(readFileSync('dist/rr-seo-catalogue.json','utf8'));assert.equal(cat.articles.filter(x=>x.path===route).length,1);
 record('exact canonical, SEO, OG/Twitter, Article and BreadcrumbList JSON-LD, sitemap RSS llms catalogue',url);
 writeFileSync(join(out,'discovery.json'),JSON.stringify({url,title:$('title').text(),description:meta($,'description'),schemas,sitemap:sm,rss,llms},null,2));
 const root=resolve('dist');
 server=createServer((req,res)=>{try{let p=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(p!==root&&!p.startsWith(root+sep))return res.writeHead(403).end();if(statSync(p).isDirectory())p=join(p,'index.html');res.writeHead(200,{'Content-Type':types[extname(p)]||'application/octet-stream','Content-Length':statSync(p).size});createReadStream(p).pipe(res);}catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const host='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{if(new URL(r.request().url()).origin!==host){external.push(r.request().url());return r.abort();}return r.continue();});
 for(const width of [390,768,1024,1366]){
  await page.setViewportSize({width,height:844});assert.equal((await page.goto(host+route)).status(),200);
  const hero=page.locator('.article-featured-image img');await hero.evaluate(e=>e.decode());
  const geom=await hero.evaluate(e=>({w:e.naturalWidth,h:e.naturalHeight,fit:getComputedStyle(e).objectFit,inside:e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth+1}));
  assert.deepEqual(geom,{w:f.width,h:f.height,fit:'contain',inside:true});
  const tables=await page.locator('.article-body table').evaluateAll(ts=>ts.map(t=>{const b=t.getBoundingClientRect();t.scrollLeft=t.scrollWidth;const end=t.scrollLeft; t.scrollLeft=0;return {width:t.clientWidth,scrollWidth:t.scrollWidth,scrollEnd:end,inside:b.left>=0&&b.right<=innerWidth+1,overflow:getComputedStyle(t).overflowX};}));
  assert.equal(tables.length,2);for(const t of tables){assert.ok(t.inside);assert.ok(t.scrollWidth<=t.width+1||(['auto','scroll'].includes(t.overflow)&&t.scrollEnd>0));}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Article overflow '+width);
  assert.ok(await page.locator('#sources').isVisible());await page.screenshot({path:join(out,'article-'+width+'.png'),fullPage:true});
  await page.goto(host+'/education/');const card=page.locator('.publication-card').filter({has:page.locator('h3 a[href="'+route+'"]')});assert.equal(await card.count(),1);
  const thumb=card.locator('.publication-thumbnail img');await thumb.scrollIntoViewIfNeeded();await thumb.evaluate(e=>e.decode());
  assert.equal(await thumb.getAttribute('src'),d.featuredImage.thumbnail.src);
  const tg=await thumb.evaluate(e=>({w:e.naturalWidth,h:e.naturalHeight,fit:getComputedStyle(e).objectFit,inside:e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth+1}));
  assert.deepEqual(tg,{w:480,h:270,fit:'contain',inside:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  result.responsive.push({width,hero:geom,tables,thumbnail:tg});record('responsive '+width,{tables,geom,tg});
 }
 for(const href of links)assert.equal((await page.goto(host+href)).status(),200);
 await page.goto(host+'/search/?q='+encodeURIComponent('Udyam Registration Traders Registration Timing'));
 await page.locator('#search-results a[href="'+route+'"]').first().waitFor({timeout:30000});
 const hits=await page.evaluate(async()=>{const pf=await import('/pagefind/pagefind.js');const all=await pf.search(null);return Promise.all(all.results.map(h=>h.data()));});
 const match=hits.filter(h=>new URL(h.url,host).pathname.replace(/index\.html$/,'')===route);
 assert.equal(match.length,1);assert.ok(match[0].content.includes('registration'));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 record('Pagefind exact membership and UI query, internal HTTP 200, no browser errors or external requests',true);
 await page.screenshot({path:join(out,'search.png'),fullPage:true});
}catch(e){result.failure=e.stack;throw e;}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));}
