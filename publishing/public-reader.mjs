import MarkdownIt from 'markdown-it';
import {resolveArticleSeo} from '../src/lib/article-seo.mjs';
import {readPublishedArticle,readActiveMedia,publicPayloadHash} from './public-catalogue.mjs';
import {mediaPathPattern,replaceInlineTokens,readVerifiedDerivative} from './public-media-contract.mjs';

// A staging-only reader. The generated shell and inventory come from the exact
// same static build as the Worker assets; only public-content D1 and the
// separate derivative bucket may be bound, never staff originals.
export const readerContextPath='/rr-reader-context-check';
export const readerOrigin='https://public-staging.ruleandratio.in';
export const HEAD='<!--RR_PUBLIC_READER_HEAD-->',BODY='<!--RR_PUBLIC_READER_BODY-->';
const sectionInfo={
 education:['education','Legal education'],research:['research','Research & analysis'],
 legislation:['bare-acts','Legislation'],procedure:['procedures','Procedural guide'],
 institution:['institutions','Legal institutions']
};
const candidate=/^\/(education|research|bare-acts|procedures|institutions)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/;
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const meta=(name,value,property=false)=>'<meta '+(property?'property':'name')+'="'+esc(name)+'" content="'+esc(value)+'">';
const md=new MarkdownIt({html:false,linkify:false}).disable('image');
const defaultLink=md.validateLink.bind(md);
md.validateLink=value=>defaultLink(value)&&!value.startsWith('//')&&!/^[a-z][a-z0-9+.-]*:/i.test(value.replace(/^https?:/i,''));
const day=s=>new Date(s*1000).toISOString().slice(0,10);
const format=d=>new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
const dated=d=>'<time datetime="'+esc(d)+'">'+esc(format(d))+'</time>';
const assert=(v,msg)=>{if(!v)throw Error(msg)};
export function fillShell(shell,head,body){
 assert(typeof shell==='string'&&shell.split(HEAD).length===2&&shell.split(BODY).length===2,'Invalid reader shell');
 return shell.replace(HEAD,()=>head).replace(BODY,()=>body);
}
function figure(p,featured=false){
 const v=featured?p.featured:p.image;
 return '<figure class="publication-image '+(featured?'article-featured-image':'article-inline-image')+'"><div class="publication-image-frame"><img src="'+esc(v.src)+'" alt="'+esc(p.alt)+'" width="'+v.width+'" height="'+v.height+'" loading="'+(featured?'eager':'lazy')+'" decoding="async"></div><figcaption>'+(p.caption?'<span class="publication-image-caption">'+esc(p.caption)+'</span>':'')+'<span class="publication-image-credit">Image: '+esc(p.credit)+'</span></figcaption></figure>';
}
function markdown(body,placements=[]){
 const tokens=md.parse(body,{}),used=new Set(),toc=[];
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i];if(t.type!=='heading_open')continue;
  const inline=tokens[i+1];
  const label=(inline?.children??[]).filter(c=>c.type==='text'||c.type==='code_inline').map(c=>c.content).join('')||inline?.content||'Section';
  const base='rr-heading-'+(label.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,72)||'section');
  let id=base,n=2;while(used.has(id))id=base+'-'+n++;
  used.add(id);t.attrSet('id',id);
  if(t.tag==='h2'||t.tag==='h3')toc.push({id,label,sub:t.tag==='h3'});
 }
 replaceInlineTokens(tokens,placements,p=>figure(p));
 return {html:md.renderer.render(tokens,md.options,{}),toc};
}
const basicHead=(title,description)=>'<title>'+esc(title)+'</title>'+meta('description',description)+meta('robots','noindex, nofollow');
export function renderArticle(shell,inventory,article){
 const p=article.payload,info=sectionInfo[p.type];
 assert(info,'Unsupported public article type');
 const sectionPath='/'+info[0]+'/',label=inventory.labels[sectionPath];
 assert(typeof label==='string'&&label,'Missing section route');
 const topicLinks=p.areas.map(area=>{
  const path='/areas-of-law/'+area+'/',name=inventory.labels[path];
  assert(typeof name==='string'&&name,'Unknown subject hub');
  return '<a href="'+esc(path)+'">'+esc(name)+'</a>';
 }).join('');
 const statuteLinks=(p.statuteRefs??[]).map(ref=>{
  const act='/bare-acts/acts/'+ref.act+'/',path=ref.provision?act+'provisions/'+ref.provision+'/':act;
  const name=inventory.labels[path],actName=inventory.labels[act];
  assert(typeof name==='string'&&name&&typeof actName==='string'&&actName,'Unresolved statutory reference');
  return '<li><a href="'+esc(path)+'">'+esc(ref.provision?actName+' — '+name:name)+'</a></li>';
 }).join('');
 const content=markdown(p.body,p.inlineImages??[]),seo=resolveArticleSeo(p.title,p.description,p.seo);
 let head=basicHead(seo.pageTitle,seo.metaDescription)+meta('og:title',seo.socialTitle,true)+meta('og:description',seo.socialDescription,true)+meta('og:type','article',true)+meta('og:site_name','Rule & Ratio',true)+meta('twitter:card','summary')+meta('twitter:title',seo.socialTitle)+meta('twitter:description',seo.socialDescription);
 if(p.featuredImage){
  const v=p.featuredImage.featured,url=readerOrigin+v.src;
  head=head.replace(meta('twitter:card','summary'),meta('twitter:card',v.width>=300&&v.height>=157?'summary_large_image':'summary'))+meta('og:image',url,true)+meta('og:image:width',v.width,true)+meta('og:image:height',v.height,true)+meta('og:image:alt',p.featuredImage.alt,true)+meta('twitter:image',url)+meta('twitter:image:alt',p.featuredImage.alt);
 }
 const crumbs='<nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="'+esc(sectionPath)+'">'+esc(label)+'</a><span aria-hidden="true">/</span><span aria-current="page">'+esc(p.title)+'</span></nav>';
 const sources=p.sources.map(s=>'<li><a href="'+esc(s.url)+'">'+esc(s.title)+'</a> <span class="source-kind">'+(s.kind==='primary'?'Primary source':'Secondary source')+'</span>'+(s.pinpoint?' <span class="pinpoint">'+esc(s.pinpoint)+'</span>':'')+'</li>').join('');
 const toc=content.toc.length?'<aside class="article-toc"><nav aria-label="Article contents"><h2>In this article</h2><ol>'+content.toc.map(h=>'<li'+(h.sub?' class="toc-sub"':'')+'><a href="#'+esc(h.id)+'">'+esc(h.label)+'</a></li>').join('')+'<li><a href="#sources">Sources and references</a></li></ol></nav></aside>':'';
 const body=crumbs+'<article class="article-shell"><header class="article-header"><p class="kicker">'+esc(info[1]+' · '+p.jurisdiction)+'</p><h1>'+esc(p.title)+'</h1><p class="intro">'+esc(p.description)+'</p><div class="byline"><span>By <strong>'+esc(p.author)+'</strong></span><span>Reviewed by <strong>'+esc(p.reviewer)+'</strong></span></div><div class="publication-meta"><span>Published '+dated(day(article.publishedAt))+'</span><span>Last reviewed '+dated(p.reviewedAt)+'</span></div>'+(article.updatedAt>article.publishedAt?'<p class="notice">Last updated '+dated(day(article.updatedAt))+'</p>':'')+'<div class="article-topics">'+topicLinks+'</div></header>'+(p.featuredImage?figure(p.featuredImage,true):'')+'<div class="article-columns"><div class="article-main"><div class="prose article-body">'+content.html+'</div>'+(statuteLinks?'<section class="article-sources"><h2>Statutory references</h2><ul class="reference-list">'+statuteLinks+'</ul></section>':'')+'<section class="article-sources" id="sources" aria-labelledby="source-title"><h2 id="source-title">Sources and references</h2><ol>'+sources+'</ol></section><p class="notice article-disclaimer">This publication provides general legal information, not advice on individual matters. Consult the original legal sources and verify subsequent developments before relying on it.</p></div>'+toc+'</div></article>';
 return fillShell(shell,head,body);
}
function response(request,html,status,extra={}){
 const headers=new Headers({'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',...extra});
 return new Response(request.method==='HEAD'?null:html,{status,headers});
}
export function createPublicReader({shell,inventory}){
 fillShell(shell,'','');
 assert(Array.isArray(inventory.paths)&&Array.isArray(inventory.slugs)&&inventory.labels,'Invalid reader inventory');
 const paths=new Set(inventory.paths),slugs=new Set(inventory.slugs);
 const errorPage=(request,status,title,description,extra)=>response(request,fillShell(shell,basicHead(title+' | Rule & Ratio',description),'<h1>'+esc(title)+'</h1><p>'+esc(description)+'</p><a href="/">Return to Rule &amp; Ratio</a>'),status,extra);
 const missing=request=>errorPage(request,404,'Page not found','The page may not have been published yet.');
 const unavailable=request=>errorPage(request,503,'Publication temporarily unavailable','Please try again later.',{'Retry-After':'60'});
 const staticResponse=async(request,env)=>{
  const r=await env.ASSETS.fetch(request),headers=new Headers(r.headers);
  headers.set('X-Robots-Tag','noindex, nofollow');
  return new Response(request.method==='HEAD'?null:r.body,{status:r.status,statusText:r.statusText,headers});
 };
 return {async fetch(request,env){
  const url=new URL(request.url);
  if(env.READER_MODE!=='staging'||env.READER_ORIGIN!==readerOrigin||url.origin!==readerOrigin)return errorPage(request,421,'Reader unavailable','This reader is restricted to its staging origin.');
  if(!['GET','HEAD'].includes(request.method))return errorPage(request,405,'Method not allowed','Only public reading is enabled.',{'Allow':'GET, HEAD'});
  try{
   if(url.pathname===readerContextPath)return new Response(request.method==='HEAD'?null:await publicPayloadHash(JSON.stringify({shell,inventory})),{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
   if(url.pathname==='/portal-media'||url.pathname.startsWith('/portal-media/')){
    const m=mediaPathPattern.exec(url.pathname);
    if(!m)return missing(request);
    const active=await readActiveMedia(env.PUBLIC_CONTENT,m[1],m[2]);
    if(!active||paths.has(active.article.path)||slugs.has(active.article.payload.slug))return missing(request);
    const now=Math.floor(Date.now()/1000);
    if(active.article.publishedAt>now||active.article.updatedAt>now)return unavailable(request);
    const bytes=await readVerifiedDerivative(env.PUBLIC_MEDIA,active.descriptor);
    // Verify again after object read so a concurrent withdrawal cannot be
    // treated as an indefinitely cached authorization.
    const current=await readActiveMedia(env.PUBLIC_CONTENT,m[1],m[2]);
    if(!current||paths.has(current.article.path)||slugs.has(current.article.payload.slug))return missing(request);
    if(current.article.publishedAt>now||current.article.updatedAt>now||['bytes','width','height','mime','src'].some(k=>current.descriptor[k]!==active.descriptor[k]))return unavailable(request);
    return new Response(request.method==='HEAD'?null:bytes,{headers:{'Content-Type':'image/webp','Content-Length':String(bytes.length),'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
   }
   const m=url.pathname.match(candidate);
   if(!m||m[2].length>80)return await staticResponse(request,env);
   const canonical='/'+m[1]+'/'+m[2]+'/';
   // Real static output always wins. Reserved source slugs (including drafts)
   // cannot become new portal routes, even in a different public section.
   if(paths.has(canonical))return await staticResponse(request,env);
   if(slugs.has(m[2])||(m[1]==='bare-acts'&&m[2]==='acts'))return missing(request);
   const article=await readPublishedArticle(env.PUBLIC_CONTENT,canonical);
   if(!article)return missing(request);
   if(article.publishedAt>Math.floor(Date.now()/1000)||article.updatedAt>Math.floor(Date.now()/1000))return unavailable(request);
   if(url.pathname!==canonical)return response(request,'',308,{'Location':canonical+url.search});
   return response(request,renderArticle(shell,inventory,article),200,{'X-RR-Public-Payload-SHA256':await publicPayloadHash(JSON.stringify(article.payload)),'X-RR-Public-Generation':String(article.generation)});
  }catch{return unavailable(request)}
 }};
}
