// Pure, browser-safe heuristic. The score is checklist completion, not predicted search rank.
export function analyzeSeo({title='',description='',keyword='',slug='',text='',headings=[],paragraphs=[],links=[],referenceCount=0,noindex=false,approximate=false}={}){
 const words=value=>String(value).match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)??[];
 const normalize=value=>words(value).join(' ').toLowerCase();
 const phrase=normalize(keyword),has=value=>Boolean(phrase)&&(' '+normalize(value)+' ').includes(' '+phrase+' ');
 const count=words(text).length,checks=[];
 const add=(label,ok,good,bad)=>checks.push({label,status:ok?'pass':'review',detail:ok?good:bad});
 const note=(label,detail)=>checks.push({label,status:'info',detail});
 const length=title?title.length+' | Rule & Ratio'.length:0;
 add('Search title',length>0&&length<=65,length+' characters including site name (up to 65 suggested).',length+' characters including site name. Add a concise title; longer titles may be truncated.');
 add('Meta description',description.length>=70&&description.length<=160,description.length+' characters (70–160 suggested).',description.length+' characters. Consider a clear 70–160 character summary.');
 add('URL slug',/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug),'Readable lowercase route.','Use a short, descriptive lowercase slug.');
 if(phrase){
  for(const [label,value] of [['Focus phrase in title',title],['Focus phrase in description',description],['Focus phrase in introduction',paragraphs[0]??''],['Focus phrase in article',text]])add(label,has(value),'Present.','Not found. Use the phrase naturally if relevant.');
  if(headings.length)add('Focus phrase in headings',headings.some(h=>has(h.text)),'Present in a heading.','Consider a relevant descriptive heading; do not force a phrase.');
  else note('Focus phrase in headings','No headings available to assess.');
 }else note('Focus phrase','Optional. Enter a phrase to assess placement; skipped checks do not reduce the score.');
 const levels=headings.map(h=>Number(h.level));
 if(levels.length)add('Heading hierarchy',levels[0]===2&&levels.every((v,i)=>v>=2&&v<=6&&(!i||v<=levels[i-1]+1)),'Starts at H2 with no skipped levels.','Use H2 for main sections, then H3/H4 without skipping levels. The article title supplies H1.');
 else if(count>=300)add('Heading structure',false,'','Consider descriptive section headings for longer articles.');
 else note('Heading structure','Short articles may not need headings.');
 note('Article length',count+' words (approx.). Legal accuracy and completeness take priority over word targets.');
 const sentenceCounts=paragraphs.flatMap(p=>p.split(/[.!?]+(?:\s+|$)/u).map(s=>words(s).length).filter(Boolean));
 const long=sentenceCounts.filter(n=>n>35).length;
 note('Readability',sentenceCounts.length?long+' of '+sentenceCounts.length+' estimated sentences exceed 35 words. Review long sentences where clarity permits; citations and abbreviations can affect this estimate.':'Not enough prose to estimate sentence length.');
 let internal=0,external=0,other=0;
 const linkedPaths=new Set(),normalizedLinks=new Set();
 for(const href of new Set(links)){
  try{
   if(!/^https?:\/\//i.test(href)&&!/^\/(?!\/)/.test(href)){other++;continue}
   const u=new URL(href,'https://ruleandratio.in');
   if(!['https:','http:'].includes(u.protocol)||u.username||u.password){other++;continue}
   if(['ruleandratio.in','www.ruleandratio.in'].includes(u.hostname)&&!u.port){const path=u.pathname.replace(/\/?$/,'/');const key='internal:'+path+u.search+u.hash;if(normalizedLinks.has(key))continue;normalizedLinks.add(key);internal++;linkedPaths.add(path)}else{if(normalizedLinks.has(u.href))continue;normalizedLinks.add(u.href);external++;}
  }catch{other++}
 }
 note('Links in article',internal+' internal, '+external+' external, '+other+' other/unclassified unique targets. Link only where useful; this does not check whether destinations are reachable.');
 note('References',referenceCount+' reference rows with a title and URL. Legal review still verifies primary authorities and pinpoints.');
 note('Indexing',noindex?'Indexing exclusion requested. This does not make the article private.':'Follows website-wide indexing rules; drafts and staging are excluded.');
 if(approximate)note('Markdown analysis','Source-mode checks are approximate; complex Markdown, references and code can affect counts.');
 const scored=checks.filter(c=>c.status!=='info'),passed=scored.filter(c=>c.status==='pass').length;
 return {checks,passed,total:scored.length,score:scored.length?Math.round(100*passed/scored.length):0,linkedPaths:[...linkedPaths]};
}

export function suggestSeoLinks(catalogue,{areas=[],keyword='',currentPath='',linkedPaths=[]}={}){
 if(catalogue?.schema!=='rr.seo-catalogue.v1'||!Array.isArray(catalogue.articles)||catalogue.articles.length>1000)throw Error('Invalid public catalogue');
 const phrase=keyword.trim().toLowerCase(),seen=new Set([currentPath,...linkedPaths]),results=[];
 for(const a of catalogue.articles){
  if(!a||typeof a.path!=='string'||!/^\/(?:news|judgments|bare-acts|procedures|research|education|institutions)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(a.path)||a.path.length>160||typeof a.title!=='string'||!a.title.trim()||a.title.length>300||!Array.isArray(a.areas)||a.areas.length>50||!a.areas.every(v=>typeof v==='string'))continue;
  if(seen.has(a.path))continue;seen.add(a.path);
  const shared=a.areas.filter(v=>v!=='general'&&areas.includes(v)).length,match=Boolean(phrase)&&a.title.toLowerCase().includes(phrase);
  if(shared||match)results.push({path:a.path,title:a.title,score:shared*2+Number(match)*3,reason:match?'Matching focus phrase':'Shared legal subject'});
 }
 return results.sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title)).slice(0,5);
}
