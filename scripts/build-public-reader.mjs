import {readFileSync,readdirSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join,relative,sep,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {load} from './html-dom.mjs';
import {parseDocument} from 'yaml';
import {HEAD,BODY,fillShell} from '../publishing/public-reader.mjs';
const assert=(v,msg)=>{if(!v)throw Error(msg)};
const posix=p=>p.split(sep).join('/');
const walk=root=>readdirSync(root,{withFileTypes:true}).flatMap(e=>{
 const path=join(root,e.name);
 assert(!e.isSymbolicLink(),'Unexpected symlink in reader build');
 return e.isDirectory()?walk(path):e.isFile()?[path]:[];
});
const slug=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const labelRoute=/^\/(?:education|research|bare-acts|procedures|institutions)\/$|^\/areas-of-law\/[a-z0-9-]+\/$|^\/bare-acts\/acts\/[a-z0-9-]+\/(?:provisions\/[a-z0-9-]+\/)?$/;
export function buildReaderContext(root){
 const dist=join(root,'dist'),paths=[],labels=Object.create(null),slugs=new Set();
 for(const f of walk(dist).filter(p=>p.endsWith('.html')&&!posix(relative(dist,p)).startsWith('pagefind/'))){
  const rel=posix(relative(dist,f)),path='/'+rel.replace(/index\.html$/,'');
  const $=load(readFileSync(f,'utf8'));
  const robots=$('meta[name="robots"]').attr('content')??'';
  assert(robots.split(',').some(v=>v.trim()==='noindex'),'Reader assets must be built with indexing disabled: '+path);
  paths.push(path);
  if(labelRoute.test(path)){
   const name=$('main h1').first().text().trim();
   assert(name,'Missing route label: '+path);labels[path]=name;
  }
 }
 for(const [folder,ext] of [['articles','.md'],['statutes','.json']]){
  for(const f of walk(join(root,'src','content',folder)).filter(p=>p.endsWith(ext))){
   const raw=readFileSync(f,'utf8');let data;
   if(ext==='.json')data=JSON.parse(raw);
   else{
    const m=raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
    assert(m,'Missing article metadata: '+basename(f));const doc=parseDocument(m[1],{uniqueKeys:true});
    assert(!doc.errors.length,'Invalid article metadata: '+basename(f));data=doc.toJS({maxAliasCount:20});
   }
   for(const s of [basename(f,ext).toLowerCase(),data?.slug])if(typeof s==='string'&&slug.test(s))slugs.add(s);
  }
 }
 for(const s of ['acts','digests'])slugs.add(s);
 const $=load(readFileSync(join(dist,'404.html'),'utf8'));
 assert($('head').length===1&&$('main#main').length===1&&$('.site-header').length===1&&$('.site-footer').length===1,'Unexpected Astro shell structure');
 $('head title,head meta:not([charset]):not([name="viewport"]):not([name="theme-color"]),head link[rel="canonical"],head link[rel="alternate"],head script[type="application/ld+json"]').remove();
 $('head').append(HEAD);
 $('main#main').removeAttr('data-pagefind-body').html(BODY);
 $('a[aria-current]').removeAttr('aria-current');
 const shell=$.html();
 fillShell(shell,'','');
 assert(!shell.includes('rr:feed'),'Unexpected article feed metadata in shell');
 return {shell,inventory:{paths:[...new Set(paths)].sort(),slugs:[...slugs].sort(),labels}};
}
function main(){
 const root=resolve(process.cwd());
 assert(!process.env.CF_PAGES,'Do not generate staging reader artifacts in a Pages deployment');
 const context=buildReaderContext(root),dir=join(root,'publishing','.generated');
 mkdirSync(dir,{recursive:true});
 assert(!lstatSync(dir).isSymbolicLink(),'Unexpected generated directory symlink');
 writeFileSync(join(dir,'reader-context.mjs'),'export default '+JSON.stringify(context)+';\n');
 console.log('Staged reader context: '+context.inventory.paths.length+' static paths; '+context.inventory.slugs.length+' reserved source slugs.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
