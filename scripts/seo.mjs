import {readdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join,relative,sep} from 'node:path';
import {load} from './html-dom.mjs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {fallbackSocialImage} from '../src/lib/social-image.mjs';
import {indexing,siteOrigin,absolute} from '../src/lib/site.mjs';

const dir='dist';
const walk=p=>readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(p,e.name)):[join(p,e.name)]);
const files=walk(dir).filter(f=>f.endsWith('.html')&&!f.includes(sep+'pagefind'+sep));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const entries=[],feed=[],socialAssets=new Map();
for(const file of files){
 const $=load(readFileSync(file,'utf8'));
 const path='/'+relative(dir,file).split(sep).join('/').replace(/index\.html$/,'');
 const robots=$('meta[name="robots"]').attr('content')||'';
 const noindex=robots.split(',').some(v=>v.trim()==='noindex');
 const canonical=$('link[rel="canonical"]').attr('href');
 assert.equal($('title').length,1,'One title required: '+path);
 assert.ok($('meta[name="description"]').attr('content'),'Missing description: '+path);
 assert.equal($('meta[name="robots"]').length,1,'One robots tag required: '+path);
 assert.ok(indexing||noindex,'Preview page is indexable: '+path);
 assert.ok($('link[rel="canonical"]').length<=1,'Duplicate canonical: '+path);
 if(canonical){assert.equal(canonical,absolute(path),'Canonical mismatch: '+path);assert.equal($('meta[property="og:url"]').attr('content'),canonical,'OG URL mismatch: '+path)}
 const socialKeys=['image','image:secure_url','image:type','image:width','image:height','image:alt'];
 const og=key=>$('meta[property="og:'+key+'"]');
 const tw=key=>$('meta[name="twitter:'+key+'"]');
 assert.equal(tw('card').length,1,'One Twitter card required: '+path);
 if(canonical){
  for(const key of socialKeys)assert.equal(og(key).length,1,'Missing or duplicate OG '+key+': '+path);
  assert.equal(tw('image').length,1);assert.equal(tw('image:alt').length,1);
  const image=og('image').attr('content'),url=new URL(image);
  assert.equal(url.origin,siteOrigin,'Social image origin mismatch: '+path);
  assert.ok(url.pathname===fallbackSocialImage.src||/^\/media\/featured-[a-f0-9]{64}\.webp$/.test(url.pathname),'Unexpected social image path');
  assert.equal(image,absolute(url.pathname));
  assert.equal(og('image:secure_url').attr('content'),image);
  assert.equal(tw('image').attr('content'),image);
  assert.ok(og('image:alt').attr('content')?.trim());
  assert.equal(tw('image:alt').attr('content'),og('image:alt').attr('content'));
  if(!socialAssets.has(url.pathname))socialAssets.set(url.pathname,await sharp(join(dir,url.pathname.slice(1))).metadata());
  const m=socialAssets.get(url.pathname);
  assert.equal(og('image:type').attr('content'),'image/'+m.format);
  assert.equal(og('image:width').attr('content'),String(m.width));
  assert.equal(og('image:height').attr('content'),String(m.height));
  assert.equal(tw('card').attr('content'),m.width>=300&&m.height>=157?'summary_large_image':'summary');
 }else{
  for(const key of socialKeys)assert.equal(og(key).length,0,'Social image without confirmed canonical origin');
  assert.equal(tw('image').length,0);assert.equal(tw('image:alt').length,0);
  assert.equal(tw('card').attr('content'),'summary');
 }
 for(const script of $('script[type="application/ld+json"]').toArray()){
  const data=JSON.parse($(script).text());
  if(['Article','NewsArticle'].includes(data['@type'])){
   const hero=$('.article-featured-image img');
   if(hero.length){
    assert.equal(data.image?.['@type'],'ImageObject');
    assert.equal(data.image.url,og('image').attr('content'));
    assert.equal(data.image.contentUrl,data.image.url);
    assert.equal(data.image.width,Number(hero.attr('width')));
    assert.equal(data.image.height,Number(hero.attr('height')));
   }else assert.equal(data.image,undefined,'Brand fallback is not article-specific structured data');
  }
 }
 if(noindex)continue;
 assert.ok(indexing&&canonical,'Indexable page lacks confirmed canonical: '+path);
 assert.ok(path!=='/search/'&&path!=='/404.html','Utility page indexable: '+path);
 entries.push(canonical);
 if($('meta[name="rr:feed"]').attr('content')==='article'){
  const published=$('meta[property="article:published_time"]').attr('content');
  assert.ok(published&&!isNaN(Date.parse(published)),'Invalid feed date: '+path);
  feed.push({url:canonical,title:$('h1').first().text(),description:$('meta[name="description"]').attr('content'),published});
 }
}
assert.ok(files.length>0,'No HTML output');
assert.ok(existsSync(join(dir,'pagefind','pagefind.js')),'Pagefind index missing');
const sitemap=join(dir,'sitemap.xml'),rss=join(dir,'rss.xml'),llms=join(dir,'llms.txt');
if(indexing){
 assert.ok(entries.includes(siteOrigin+'/'),'Launch requires reviewed content and an eligible homepage');
 assert.equal(new Set(entries).size,entries.length,'Duplicate sitemap URLs');
 assert.ok(entries.length<=50000,'Split sitemap before exceeding 50,000 URLs');
 writeFileSync(sitemap,'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+entries.sort().map(url=>'<url><loc>'+esc(url)+'</loc></url>').join('')+'</urlset>\n');
 feed.sort((a,b)=>Date.parse(b.published)-Date.parse(a.published));
 const latest=feed.slice(0,50);
 writeFileSync(rss,'<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Rule &amp; Ratio</title><link>'+esc(siteOrigin+'/')+'</link><description>Reviewed legal publications from Rule &amp; Ratio</description><language>en-IN</language><atom:link href="'+esc(siteOrigin+'/rss.xml')+'" rel="self" type="application/rss+xml"/>'+latest.map(item=>'<item><title>'+esc(item.title)+'</title><link>'+esc(item.url)+'</link><guid isPermaLink="true">'+esc(item.url)+'</guid><description>'+esc(item.description)+'</description><pubDate>'+new Date(item.published).toUTCString()+'</pubDate></item>').join('')+'</channel></rss>\n');
 const clean=value=>String(value).replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim();
 const label=value=>clean(value).replace(/[\\\[\]]/g,ch=>'\\'+ch);
 const lines=['# Rule & Ratio','','> Independent Indian legal publication featuring reviewed legal analysis and practical explanations.','','## Articles','',...feed.map(item=>'- ['+label(item.title)+']('+item.url+'): '+clean(item.description)),'','## Optional','','- [Sitemap]('+siteOrigin+'/sitemap.xml)','- [RSS]('+siteOrigin+'/rss.xml)',''];
 assert.ok(feed.every(item=>entries.includes(item.url)),'llms.txt includes non-indexable article');
 writeFileSync(llms,lines.join('\n'));
 assert.equal(readFileSync(llms,'utf8'),lines.join('\n'));
}else{rmSync(sitemap,{force:true});rmSync(rss,{force:true});rmSync(llms,{force:true})}
assert.equal(existsSync(llms),indexing,'llms.txt must be production-indexing only');
writeFileSync(join(dir,'robots.txt'),'User-agent: *\nAllow: /\n'+(indexing?'Sitemap: '+siteOrigin+'/sitemap.xml\n':''));
console.log('SEO validation passed: '+files.length+' HTML pages; '+entries.length+' indexable URLs; '+feed.length+' feed-eligible articles.');
