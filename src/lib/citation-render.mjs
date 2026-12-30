// Shared server-side renderer for Astro and the local editorial preview.
import MarkdownIt from 'markdown-it';
import {JSDOM} from 'jsdom';
import {validateCitationMetadata,resolveNotes,expandGroups,authorityParts,locatorText,citationHeading} from './citation-core.mjs';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const need=(ok,msg)=>{if(!ok)throw Error('RR-CITE: '+msg)};
const parser=new MarkdownIt({html:false,linkify:false,typographer:false});
const notePattern=/\[\^([a-z0-9]+(?:-[a-z0-9]+)*)\]/g;
parser.inline.ruler.before('link','rr_note',(state,silent)=>{
 if(state.linkLevel>0||state.src.charCodeAt(state.pos)!==91)return false;
 const m=/^\[\^([a-z0-9]+(?:-[a-z0-9]+)*)\]/.exec(state.src.slice(state.pos));
 if(!m)return false;
 if(!silent){const t=state.push('rr_note','',0);t.content=m[1]}
 state.pos+=m[0].length;return true;
});
function tokensFor(body){
 need(typeof body==='string','Original Markdown body required');
 return parser.parse(body,{});
}
export function citationModel(data,body){
 const model=validateCitationMetadata(data);
 if(model.profile==='legacy')return model;
 const tokens=tokensFor(body);
 // Reserve explicit reference headings in canonical profiles; never strip substantive prose.
 if(model.consolidated||model.profile==='scholarly-v1'){
  for(let i=0;i<tokens.length;i++){
   const t=tokens[i];if(t.type!=='inline'||tokens[i-1]?.type!=='heading_open')continue;
   const title=t.content.trim();
   const manual=/^(?:sources\s+(?:and|&)\s+(?:authorities|references)|notes\s+(?:and|&)\s+references|references|bibliography|table of cases|table of authorities|table of legislation(?: and instruments)?)$/i.test(title);
   const numberedNotes=/^notes$/i.test(title)&&tokens[i+2]?.type==='ordered_list_open';
   need(!manual&&!numberedNotes,'Manual reference section duplicates canonical citation metadata: '+title);
  }
 }
 if(model.profile==='grouped'){
  const seen=new Set();let bibliography=false;
  for(let i=0;i<tokens.length;i++){
   const t=tokens[i];if(t.type!=='inline')continue;
   if(tokens[i-1]?.type==='heading_open'){
    if(/^sources and (?:authorities|references)$/i.test(t.content.trim()))bibliography=true;
    continue;
   }
   if(bibliography)continue;
   const ch=t.children??[];
   for(const c of ch){
    if(c.type==='link_open'){
     const href=c.attrGet('href')??'';
     if(href.startsWith('#citation-')){const m=/^#citation-([1-9]\d*)$/.exec(href);need(m,'Invalid group anchor');for(const n of expandGroups(m[1],model.groups.length))seen.add(n)}
    }
   }
   // Only terminal, standalone numeric brackets in narrative text. Ordinary
   // report years such as [2025] 1 SCR 610 are not terminal citations.
   const last=ch.at(-1);
   if(last?.type==='text'){
    const m=/(?:^|\s)\[([0-9][^\]\n]*)\]\s*$/.exec(last.content);
    if(m)for(const n of expandGroups(m[1],model.groups.length))seen.add(n);
   }
  }
  need(seen.size===model.groups.length,'Unreferenced citation group(s)');
  return model;
 }
 const ids=[];
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i];if(t.type!=='inline')continue;
  const markers=(t.children??[]).filter(c=>c.type==='rr_note');
  need(!markers.length||tokens[i-1]?.type!=='heading_open','Note markers not allowed in headings');
  for(const m of markers)ids.push(m.content);
 }
 return {...model,resolved:resolveNotes(model,ids)};
}
const href=(url,label,attributes='')=>'<a href="'+esc(url)+'"'+attributes+'>'+label+'</a>';
const partsHtml=parts=>parts.map(p=>p.italic?'<i>'+esc(p.text)+'</i>':esc(p.text)).join('');
const kind=s=>'<span class="source-kind">'+(s.kind==='primary'?'Primary source':'Secondary source')+'</span>';
const pinpoint=s=>s.pinpoint?'<span class="pinpoint">'+esc(s.pinpoint)+'</span>':'';
const sourceRow=s=>href(s.url,esc(s.title))+' '+kind(s)+pinpoint(s)+'<span class="rr-print-url">'+esc(s.url)+'</span>';
const groupedTitle=s=>{
 const d=s.citationDetails;
 return d?.caseName?'<i>'+esc(d.caseName)+'</i>'+esc(s.title.slice(d.caseLabel.length)):esc(s.title);
};
const consolidatedRow=s=>{
 const d=s.citationDetails;
 const extras=[...(d?.reportedCitations??[]),...(d?.decisionDate?[new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d.decisionDate))]:[])];
 return href(s.url,groupedTitle(s))+(extras.length?'<span class="rr-citation-details">; '+extras.map(esc).join('; ')+'</span>':'')+(s.pinpoint?'; '+pinpoint(s):'')+' '+kind(s)+'<span class="rr-print-url">'+esc(s.url)+'</span>';
};
function groupMarkup(model){
 if(model.consolidated)return '<span id="sources-and-authorities" class="rr-reference-alias" aria-hidden="true"></span><ul class="rr-citation-groups rr-consolidated" role="list">'+model.groups.map(g=>'<li class="rr-citation-group" id="citation-'+g.number+'"><span class="rr-citation-label">['+g.number+']</span><div class="rr-group-content"><ul class="rr-citation-sources" role="list">'+g.sources.map(s=>'<li class="rr-citation-source" data-source-id="'+esc(s.sourceId)+'">'+consolidatedRow(s)+'</li>').join('')+'</ul>'+(g.qualifier?'<p class="rr-group-qualifier">'+esc(g.qualifier)+'</p>':'')+'</div></li>').join('')+'</ul>';
 return '<ul class="rr-citation-groups" role="list">'+model.groups.map(g=>'<li class="rr-citation-group" id="citation-'+g.number+'"><span class="rr-citation-label">['+g.number+']</span><ul class="rr-citation-sources" role="list">'+g.sources.map(s=>'<li class="rr-citation-source">'+sourceRow(s)+'</li>').join('')+'</ul></li>').join('')+'</ul>';
}
function access(a,includePinpoint=true){
 return '<ul class="rr-authority-access" role="list">'+a.sources.map((s,i)=>'<li>'+href(s.url,esc(i===0?'Source document':'Alternative access '+i))+' '+kind(s)+(includePinpoint?pinpoint(s):'')+'<span class="rr-print-url">'+esc(s.url)+'</span></li>').join('')+'</ul>';
}
function useMarkup(model,u){
 const a=u.authority,s=a.source;
 const cross=u.first?' '+href('#rr-note-'+model.namespace+'-'+u.first.id,'(n '+u.first.number+')'):'';
 return '<div class="rr-note-use">'+(u.signal?esc(u.signal)+' ':'')+partsHtml(authorityParts(s,Boolean(u.first)))+cross+', '+esc(locatorText(u.locator))+(u.qualifier?'; '+esc(u.qualifier):'')+';'+access(a)+'</div>';
}
function bibliography(model){
 const a=[...model.authorities.values()];
 const sorted=values=>values.sort((x,y)=>(x.source.citationData.sortKey??x.source.citationData.author??x.source.title).localeCompare(y.source.citationData.sortKey??y.source.citationData.author??y.source.title)||x.source.title.localeCompare(y.source.title)||x.source.authorityId.localeCompare(y.source.authorityId));
 const used=new Set(model.resolved.flatMap(n=>n.uses.map(u=>u.authorityId)));
 const cited=a.filter(x=>used.has(x.source.authorityId));
 const categories=[['Table of cases',['judgment']],['Table of legislation and instruments',['legislation','instrument','treaty']],['Bibliography',authorityTypesExcept()]];
 const render=(label,items)=>items.length?'<section class="rr-bibliography"><h3>'+label+'</h3><ul role="list">'+sorted(items).map(x=>'<li>'+partsHtml(authorityParts(x.source))+access(x,false)+'</li>').join('')+'</ul></section>':'';
 const rest=categories.flatMap(([label,types])=>model.bibliography?render(label,cited.filter(x=>types.includes(x.source.authorityType))):'').join('');
 return rest+render('Further reading',a.filter(x=>!used.has(x.source.authorityId)&&x.source.furtherReading));
}
function authorityTypesExcept(){return ['book','chapter','journal','report','web','newspaper','foreign','dataset','other']}
function noteMarkup(model,data){
 const list='<ol class="rr-citation-notes" role="list">'+model.resolved.map(n=>'<li class="rr-citation-note" id="'+esc(n.anchor)+'"><span class="rr-citation-label">'+n.number+'.</span><div class="rr-note-body">'+n.uses.map(u=>useMarkup(model,u)).join('')+(n.qualifier?'<p>'+esc(n.qualifier)+'</p>':'')+'<a class="rr-note-return" href="#'+esc(n.back)+'" aria-label="Return to reference '+n.number+'">Return to text</a></div></li>').join('')+'</ol>';
 return list+bibliography({...model,bibliography:data.citationBibliography===true});
}
export function renderCitations(data,body,html){
 const model=citationModel(data,body);
 const heading=citationHeading(data);
 if(model.profile==='legacy')return {profile:model.profile,heading,body:html,references:null};
 if(model.profile==='grouped'){
  if(model.consolidated){
   const fragment=JSDOM.fragment(html),reserved=new Set(['sources','source-title','sources-and-authorities',...model.groups.map(g=>'citation-'+g.number)]);
   need([...fragment.querySelectorAll('[id]')].every(e=>!reserved.has(e.id)),'Conflicting canonical reference anchor');
  }
  return {profile:model.profile,heading,body:html,references:groupMarkup(model)};
 }
 // Transform only actual text nodes in the trusted rendered Markdown, and
 // require the exact AST-derived occurrence sequence before returning HTML.
 const fragment=JSDOM.fragment(html),doc=fragment.ownerDocument;
 const walker=doc.createTreeWalker(fragment,4);const nodes=[];
 while(walker.nextNode())nodes.push(walker.currentNode);
 let index=0;
 for(const node of nodes){
  const parent=node.parentElement;
  if(!parent||parent.closest('pre,code,a,script,style,textarea,h1,h2,h3,h4,h5,h6'))continue;
  const value=node.nodeValue;notePattern.lastIndex=0;
  const matches=[...value.matchAll(notePattern)];if(!matches.length)continue;
  let pos=0;const chunk=doc.createDocumentFragment();
  for(const m of matches){
   const n=model.resolved[index++];
   need(n&&m[1]===n.id,'Rendered note marker order differs from Markdown AST');
   chunk.append(doc.createTextNode(value.slice(pos,m.index)));
   const sup=doc.createElement('sup'),a=doc.createElement('a');
   sup.className='rr-note-marker';a.id=n.back;a.href='#'+n.anchor;a.setAttribute('aria-label','Note '+n.number);a.textContent=String(n.number);sup.append(a);chunk.append(sup);pos=m.index+m[0].length;
  }
  chunk.append(doc.createTextNode(value.slice(pos)));node.replaceWith(chunk);
 }
 need(index===model.resolved.length,'Rendered note marker count differs from Markdown AST');
 const ids=[...fragment.querySelectorAll('[id]')].map(e=>e.id);
 need(new Set(ids).size===ids.length&&model.resolved.every(n=>!ids.includes(n.anchor)),'Duplicate citation/heading anchor');
 const template=doc.createElement('template');template.content.append(fragment);
 return {profile:model.profile,heading,body:template.innerHTML,references:noteMarkup(model,data)};
}
