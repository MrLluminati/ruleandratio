import {stringify} from 'yaml';
import {seoTextLimits,validArticleSeo} from '../src/lib/article-seo.mjs';
import {esc,sidebarIcon} from './editorial-ui.mjs';
import {visualBody} from './visual-authoring.mjs';

export const subjects={
 'constitutional-law':'Constitutional law','criminal-law':'Criminal law','civil-procedure':'Civil procedure','commercial-law':'Commercial law','arbitration':'Arbitration & ADR','msme-law':'MSME law','property-rera':'Property & RERA','consumer-protection':'Consumer protection','corporate-law':'Corporate law','labour-employment':'Labour & employment','family-law':'Family law','taxation':'Taxation','administrative-law':'Administrative law','service-law':'Service law','banking-finance':'Banking & finance','insolvency':'Insolvency & bankruptcy','intellectual-property':'Intellectual property','technology-law':'Cyber & technology law','environmental-law':'Environmental law','human-rights':'Human rights','insurance-law':'Insurance law','competition-law':'Competition law','international-law':'International law','election-law':'Election law','education-law':'Education law','health-law':'Medical & healthcare law','trusts-societies':'Trusts & societies','legal-ethics':'Legal ethics','general':'General legal studies'
};
const types={education:'Legal education',research:'Research',legislation:'Legislation analysis',procedure:'Procedure',institution:'Institutions'};
const authors={Person:'Individual author',Organization:'Organisation'};
const own=(o,k)=>Object.hasOwn(o,k);
const invalid=message=>{throw Object.assign(Error(message),{status:422})};
const clean=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n;
const slug=s=>typeof s==='string'&&s.length<=80&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const normalize=s=>String(s??'').replace(/\r\n?/g,'\n');
const rowKeys=['title','url','kind','pinpoint'];
export function canStructure(kind,draft){
 if(kind!=='article')return false;
 if(!draft)return true;
 const d=draft.data;
 return validArticleSeo(d.seo)&&slug(d.slug)&&own(types,d.type)&&['title','description','author','jurisdiction'].every(k=>typeof d[k]==='string')&&['title','author','jurisdiction'].every(k=>!/[\r\n\u0000]/.test(d[k]))&&(!own(d,'authorType')||own(authors,d.authorType))&&Array.isArray(d.areas)&&d.areas.length>0&&new Set(d.areas).size===d.areas.length&&d.areas.every(a=>own(subjects,a))&&!d.judgment&&!d.news&&(!own(d,'sources')||Array.isArray(d.sources)&&d.sources.length<=100&&d.sources.every(s=>s&&Object.keys(s).every(k=>rowKeys.includes(k))&&rowKeys.every(k=>!own(s,k)||typeof s[k]==='string'&&!/[\r\n\u0000]/.test(s[k]))));
}
const sourceSlots=draft=>Math.min(100,(draft?.data.sources?.length??0)+5);
const field=(name,label,value,max,extra='')=>'<label>'+esc(label)+'<input name="'+esc(name)+'" value="'+esc(value??'')+'" maxlength="'+max+'" '+extra+'></label>';
const area=(name,label,value,max,rows)=>'<label for="structured-'+esc(name)+'">'+esc(label)+'</label><textarea id="structured-'+esc(name)+'" name="'+esc(name)+'" maxlength="'+max+'" rows="'+rows+'" required>'+'\n'+esc(value??'')+'</textarea>';
const select=(name,label,values,selected)=>'<label>'+esc(label)+'<select name="'+esc(name)+'">'+Object.entries(values).map(([v,l])=>'<option value="'+esc(v)+'"'+(selected===v?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
const hidden=(n,v)=>'<input type="hidden" name="'+esc(n)+'" value="'+esc(v)+'">';
export function structuredFields(draft=null,featuredPanel=''){
 const d=draft?.data??{},existing=d.sources??[];
 const sourceRow=(i,s={},isNew=true)=>{const prefix='authority-'+i+'-',num=typeof i==='number'?i+1:'INDEX';
  return '<details class="authority-row" data-source-index="'+esc(i)+'"'+(isNew?' data-new':'')+(!isNew||i===0?' open':'')+'><summary>Reference '+num+(s.title?' — '+esc(s.title):' (optional)')+'</summary>'+field(prefix+'title','Reference '+num+' title',s.title,500)+field(prefix+'url','Reference '+num+' URL',s.url,4000,'type="url"')+select(prefix+'kind','Reference '+num+' type',{primary:'Primary authority',secondary:'Secondary source'},s.kind??'primary')+field(prefix+'pinpoint','Reference '+num+' pinpoint',s.pinpoint,1000)+(!isNew?'<label class="check"><input type="checkbox" name="'+prefix+'remove" value="yes"> Remove this reference</label>':'')+'<button type="button" class="button secondary" data-remove-source hidden>Remove reference</button></details>';
 };
 const sources=Array.from({length:sourceSlots(draft)},(_,i)=>sourceRow(i,existing[i],i>=existing.length)).join('');
 const seo=d.seo??{};
 const seoField=(key,label)=>field('seo-'+key,label,seo[key],seoTextLimits[key]);
 return hidden('mode','structured')+(!draft?hidden('kind','article'):'')+'<div class="authoring"><div class="writing-column"><div class="title-field">'+field('title','Publication title',d.title,300,'required')+'</div><h2>Article content</h2>'+visualBody(draft?.body??'')+'<div class="article-end-panels"><div class="article-end-tabs" data-end-tabs hidden role="tablist" aria-label="Article details"><button type="button" role="tab" id="references-tab" aria-controls="references-panel" aria-selected="true" data-end-tab="references">References</button><button type="button" role="tab" id="seo-tab" aria-controls="seo-panel" aria-selected="false" tabindex="-1" data-end-tab="seo">SEO</button></div><details class="settings-group references-panel" id="references-panel" data-end-panel="references" open><summary>References</summary><p class="muted">Add references as needed, up to 100. Blank new rows are ignored. Legal approval still requires primary sources and pinpoints.</p><div data-source-list>'+sources+'</div><template data-source-template>'+sourceRow('INDEX')+'</template><div class="actions"><button type="button" class="button secondary" data-add-source hidden>+ Add reference</button><span class="muted" data-source-count></span></div></details><details class="settings-group seo-panel" id="seo-panel" data-end-panel="seo" open><summary>Search engine optimization</summary><p class="muted">The article description is also the visible introduction. SEO overrides are optional and are reviewed with the article. Search engines may display different text.</p>'+area('description','Description',d.description,1500,4)+seoField('title','SEO title (optional)')+seoField('description','Meta description (optional)')+'<p class="muted">Leave overrides blank to use the article title and description. The site name is appended to the search title.</p>'+seoField('focusKeyword','Focus keyword (optional)')+'<p class="muted">Internal editorial guidance only; not emitted as a meta keywords tag.</p><div class="seo-counts" data-seo-counts hidden><span data-seo-title-count></span><span data-seo-description-count></span></div><div class="seo-preview" data-seo-preview hidden><strong>Search result preview</strong><span class="seo-site" data-seo-url>ruleandratio.in</span><span class="seo-preview-title" data-seo-preview-title></span><span class="seo-preview-description" data-seo-preview-description></span></div><div class="seo-analysis" data-seo-analysis hidden aria-live="polite"></div><div class="seo-link-panel" data-seo-link-panel hidden><h3>Internal linking suggestions</h3><p class="muted">Find related published articles using selected legal subjects and focus phrase. The lookup downloads a public catalogue; draft text stays in this browser. Review every proposed link for relevance.</p><button class="button secondary" type="button" data-seo-load-links>Find related publications</button><p class="muted" data-seo-link-status role="status"></p><ul data-seo-link-results></ul></div><h3>Search indexing</h3><p class="muted">Canonical URL follows the publication route automatically. Drafts and staging pages are never indexable; this control can additionally exclude a public article from indexing.</p><label class="check"><input type="checkbox" name="seo-noindex" value="yes"'+(seo.noindex?' checked':'')+'> Exclude from search engine indexing</label><h3>Social sharing</h3>'+seoField('socialTitle','Social title (optional)')+seoField('socialDescription','Social description (optional)')+'<div class="seo-preview" data-social-preview hidden><strong>Social preview (text)</strong><span class="seo-preview-title" data-social-title></span><span class="seo-preview-description" data-social-description></span></div><p class="muted">Public sharing uses the reviewed featured image or the branded fallback.</p></details></div></div><div class="settings-dock" data-settings-dock><div class="settings-heading" hidden data-settings-heading><strong>Publication settings</strong><button type="button" class="button secondary sidebar-toggle" data-toggle-settings aria-controls="publication-settings" aria-expanded="true" aria-label="Hide settings" title="Hide settings">'+sidebarIcon('right')+'</button></div><div class="settings-column" id="publication-settings" role="region" aria-label="Publication settings"><details class="settings-group" open><summary>Publication details</summary>'+field('slug','URL slug',d.slug,80,'required pattern="[a-z0-9]+(-[a-z0-9]+)*"'+(draft?' readonly':''))+'<p class="muted">Use lowercase words and hyphens. Fixed after creation.</p><div class="meta-grid">'+select('type','Publication type',types,d.type??'education')+field('jurisdiction','Jurisdiction',d.jurisdiction??'India',200,'required')+field('author','Author',d.author,300,'required')+select('authorType','Author type',authors,d.authorType??'Person')+'</div>'+'</details><details class="settings-group" open><summary>Laws &amp; Topics</summary><fieldset class="subject-picker"><legend>Areas of law</legend><p class="muted">Select applicable areas of law.</p><label data-subject-search-wrap hidden>Find areas of law<input type="search" data-subject-search placeholder="Search areas of law"></label><p class="muted" data-subject-summary aria-live="polite"></p><div class="subject-grid">'+Object.entries(subjects).map(([v,l])=>'<label class="check"><input type="checkbox" name="subject-'+v+'" value="yes"'+(d.areas?.includes(v)?' checked':'')+'> '+esc(l)+'</label>').join('')+'</div></fieldset></details><details class="settings-group featured-image-panel" open><summary>Featured image</summary>'+(featuredPanel||'<p class="muted">Featured image selection is unavailable in this editing mode.</p>')+'</details></div></div></div>';
}
export function structuredSource(form,{kind,draft=null,raw=null,featuredMedia=undefined,inlineMedia=undefined}={}){
 if(!canStructure(kind,draft)||form.get('mode')!=='structured'||form.has('raw'))invalid('Structured editing is unavailable for this document');
 const allowed=new Set(['mode','title','slug','type','author','authorType','jurisdiction','description','body',...Object.keys(seoTextLimits).map(k=>'seo-'+k),'seo-noindex','featured-media',...(draft?['hash','plan','status','generation']:['kind','issues'])]);
 for(const v of Object.keys(subjects))allowed.add('subject-'+v);
 for(let i=0;i<100;i++){for(const k of rowKeys)allowed.add('authority-'+i+'-'+k);if(i<(draft?.data.sources?.length??0))allowed.add('authority-'+i+'-remove')}
 for(const k of form.keys())if(!allowed.has(k))invalid('Unexpected structured authoring field');
 const d=draft?.data??{},values={};
 for(const [k,n] of [['title',300],['description',1500],['author',300],['jurisdiction',200]]){
  const value=form.get(k);if(!clean(value,n))invalid('Required field missing or too long: '+k);
  values[k]=normalize(value)===normalize(d[k])?d[k]:value;
 }
 const submittedSlug=form.get('slug'),type=form.get('type'),authorType=form.get('authorType');
 if(!slug(submittedSlug)||draft&&submittedSlug!==d.slug||!own(types,type)||!own(authors,authorType))invalid('Invalid slug or publication type');
 const areas=Object.keys(subjects).filter(v=>form.has('subject-'+v));
 if(!areas.length||areas.some(v=>form.get('subject-'+v)!=='yes'))invalid('Select valid legal subjects');
 const orderedAreas=draft&&areas.length===d.areas.length&&areas.every(v=>d.areas.includes(v))?d.areas:areas;
 const body=form.get('body');if(!clean(body,350000))invalid('Article content is required');
 const sources=[];
 for(let i=0;i<100;i++){
  const prefix='authority-'+i+'-',old=d.sources?.[i],remove=form.get(prefix+'remove'),s=Object.fromEntries(rowKeys.map(k=>[k,form.get(prefix+k)]));
  if(!old&&remove===null&&rowKeys.every(k=>s[k]===null))continue;
  if(rowKeys.some(k=>typeof s[k]!=='string')||!['primary','secondary'].includes(s.kind))invalid('Incomplete source row');
  if(remove!==null){if(remove!=='yes'||!old)invalid('Invalid source removal');continue}
  if(!old&&!s.title.trim()&&!s.url.trim()&&!s.pinpoint.trim())continue;
  if(!clean(s.title,500)||!clean(s.url,4000)||s.pinpoint.length>1000)invalid('Source '+(i+1)+' requires a title and URL');
  try{const u=new URL(s.url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)invalid('Source URL must be HTTP(S) without credentials')}catch{invalid('Invalid source URL')}
  if(old&&rowKeys.every(k=>normalize(s[k])===normalize(old[k])))sources.push(old);
  else sources.push({title:s.title,url:s.url,kind:s.kind,...(s.pinpoint.trim()?{pinpoint:s.pinpoint}:{})});
 }
 const next={...d,...values,slug:submittedSlug,type,areas:orderedAreas,draft:true};
 if(featuredMedia!==undefined){if(featuredMedia===null)delete next.featuredMedia;else next.featuredMedia=featuredMedia;}
 const seoKeys=Object.keys(seoTextLimits),hasSeo=seoKeys.some(k=>form.has('seo-'+k))||form.has('seo-noindex');
 if(hasSeo){
  // Full SEO form must be present; partial clients must not silently erase reviewed fields.
  if(!seoKeys.every(k=>form.has('seo-'+k)))invalid('Incomplete SEO metadata');
  if(form.has('seo-noindex')&&form.get('seo-noindex')!=='yes')invalid('Invalid indexing preference');
  const seo={...(d.seo??{})};
  for(const k of seoKeys){const v=form.get('seo-'+k).trim();if(v)seo[k]=v;else delete seo[k]}
  if(form.has('seo-noindex'))seo.noindex=true;else if(seo.noindex===true)delete seo.noindex;
  if(!validArticleSeo(seo))invalid('Invalid SEO metadata or field length');
  if(Object.keys(seo).length||own(d,'seo')&&Object.keys(d.seo).length===0)next.seo=seo;else delete next.seo;
 }
 // Missing optional values retain their original representation on an unchanged edit.
 if(!draft||own(d,'authorType')||authorType!=='Person')next.authorType=authorType;
 if(!draft||own(d,'sources')||sources.length)next.sources=sources;
 if(inlineMedia!==undefined){if(inlineMedia===null)delete next.inlineMedia;else next.inlineMedia=inlineMedia;}
 const nextBody=draft&&normalize(body)===normalize(draft.body)?draft.body:normalize(body);
 // Key ordering may differ but unchanged values must retain the original exact bytes.
 if(draft&&typeof raw==='string'&&Object.keys(next).length===Object.keys(d).length&&Object.keys(next).every(k=>own(d,k)&&JSON.stringify(next[k])===JSON.stringify(d[k]))&&nextBody===draft.body)return raw;
 return '---\n'+stringify(next)+'---\n'+nextBody;
}
