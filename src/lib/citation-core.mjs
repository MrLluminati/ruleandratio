// RR-CITE v1.0: metadata, authority identity and note resolution; no I/O.
export const citationProfiles=['legacy','grouped','scholarly-v1'];
export const authorityTypes=['judgment','legislation','instrument','book','chapter','journal','report','web','newspaper','treaty','foreign','dataset','other'];
export const locatorTypes=['paragraph','paragraphs','section','sections','article','articles','page','pages','clause','clauses','rule','rules','heading','table','whole'];
export const signals=['See','See also','Cf.','But see'];
export const citationDataFields=['author','shortTitle','year','jurisdiction','citation','neutralCitation','court','decisionDate','caseNumber','actNumber','identifier','date','gazette','publisher','edition','volume','issue','journal','firstPage','editor','bookTitle','site','accessed','doi','version','fullCitation','sortKey','series'];
const idOK=v=>typeof v==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v.length<=100;
const nonempty=v=>typeof v==='string'&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(v);
const need=(ok,msg)=>{if(!ok)throw Error('RR-CITE: '+msg)};
const present=(o,k)=>o[k]!==undefined;
const urlOK=v=>{try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password}catch{return false}};
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v&&v<=new Date().toISOString().slice(0,10);
const dateLabel=v=>v?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(v)):'';
export const citationProfile=d=>d.citationStyle??'legacy';
export const citationHeading=d=>citationProfile(d)==='scholarly-v1'?'Notes':d.citationGroups!==undefined?'Notes and References':'Sources and references';
export const reviewSourceTitle=(d,s)=>citationProfile(d)==='grouped'?s.citationGroup+'. '+s.title:s.title;
export function groupSources(sources){
 const groups=[];
 need(Array.isArray(sources)&&sources.length>0,'Grouped sources required');
 for(const s of sources){
  need(urlOK(s.url)&&['primary','secondary'].includes(s.kind)&&(s.pinpoint===undefined||nonempty(s.pinpoint)),'Invalid grouped source metadata');
  need(Number.isSafeInteger(s.citationGroup)&&s.citationGroup>0,'Invalid citation group');
  need(nonempty(s.title)&&!/^\d+\.\s/.test(s.title),'Remove manually duplicated group prefix');
  const last=groups.at(-1);
  if(last?.number===s.citationGroup)last.sources.push(s);
  else {need(s.citationGroup===groups.length+1,'Groups must be ordered and contiguous');groups.push({number:s.citationGroup,sources:[s]})}
 }
 return groups;
}
// A grouped source ID identifies an access manifestation, not a new authority or a note occurrence.
function consolidatedGroups(data,groups){
 const definitions=data.citationGroups;
 need(Array.isArray(definitions)&&definitions.length===groups.length,'Complete consolidated group definitions required');
 const used=new Set();
 for(const s of data.sources){
  need(idOK(s.sourceId)&&!used.has(s.sourceId),'Missing or duplicate source ID');
  used.add(s.sourceId);
  if(s.citationDetails!==undefined){
   const d=s.citationDetails;
   need(d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).every(k=>['caseName','caseLabel','reportedCitations','decisionDate'].includes(k)),'Invalid grouped citation details');
   need((d.caseName===undefined)===(d.caseLabel===undefined),'Case name and source label must be paired');
   if(d.caseName!==undefined)need(nonempty(d.caseName)&&nonempty(d.caseLabel)&&(s.title===d.caseLabel||s.title.startsWith(d.caseLabel+',')||s.title.startsWith(d.caseLabel+' —')),'Case label must match the source title');
   if(d.reportedCitations!==undefined)need(Array.isArray(d.reportedCitations)&&d.reportedCitations.length>0&&d.reportedCitations.every(nonempty)&&new Set(d.reportedCitations).size===d.reportedCitations.length,'Invalid or duplicate reported citations');
   if(d.decisionDate!==undefined)need(dateOK(d.decisionDate),'Invalid or future decision date');
  }
 }
 return groups.map((group,i)=>{
  const def=definitions[i];
  need(def&&typeof def==='object'&&!Array.isArray(def)&&Object.keys(def).every(k=>['number','sourceIds','qualifier'].includes(k)),'Invalid group definition');
  need(def.number===group.number&&Array.isArray(def.sourceIds)&&def.sourceIds.length===group.sources.length&&def.sourceIds.every((id,j)=>id===group.sources[j].sourceId),'Group source IDs must match every source in order');
  need(def.qualifier===undefined||nonempty(def.qualifier),'Invalid group qualification');
  return {...group,qualifier:def.qualifier};
 });
}
const required=(d,keys)=>{for(const key of keys)need(d[key]!==undefined&&d[key]!=='','Missing authority metadata: '+key)};
function checkAuthority(s){
 need(idOK(s.authorityId)&&authorityTypes.includes(s.authorityType),'Invalid authority identity/type');
 const d=s.citationData;
 need(d&&typeof d==='object'&&!Array.isArray(d),'Authority citationData required');
 for(const [k,v] of Object.entries(d)){
  need(citationDataFields.includes(k),'Unknown citationData field: '+k);
  need(k==='year'?Number.isSafeInteger(v)&&v>0&&v<=9999:nonempty(v),'Invalid citationData field: '+k);
 }
 for(const key of ['date','decisionDate','accessed'])if(present(d,key))need(dateOK(d[key]),'Invalid or future '+key);
 switch(s.authorityType){
 case 'judgment':need(d.citation||d.neutralCitation||(d.caseNumber&&d.court&&d.decisionDate),'Judgment needs verified citation or case number, court and date');break;
 case 'legislation':required(d,['year','jurisdiction']);break;
 case 'instrument':required(d,['author','identifier','date']);break;
 case 'book':required(d,['author','publisher','year']);break;
 case 'chapter':required(d,['author','editor','bookTitle','publisher','year','firstPage']);break;
 case 'journal':required(d,['author','year','volume','journal','firstPage']);break;
 case 'report':required(d,['author']);need(d.date||d.year,'Report date/year required');break;
 case 'web':required(d,['author','site','accessed']);break;
 case 'newspaper':required(d,['author','site','date']);break;
 case 'treaty':required(d,['identifier']);break;
 case 'dataset':required(d,['author','version','accessed']);break;
 case 'foreign':case 'other':required(d,['fullCitation','jurisdiction','identifier']);break;
 }
 need(s.furtherReading===undefined||typeof s.furtherReading==='boolean','Invalid furtherReading flag');
}
const metadataKey=s=>JSON.stringify([s.authorityType,s.title,Object.fromEntries(Object.entries(s.citationData).sort(([a],[b])=>a.localeCompare(b))),s.furtherReading===true]);
export function validateCitationMetadata(d){
 const profile=citationProfile(d),sources=d.sources??[];
 need(citationProfiles.includes(profile),'Unknown citation profile');
 need(Array.isArray(sources),'Sources must be an array');
 const scholarlyKeys=['authorityId','authorityType','citationData','furtherReading'];
 const consolidated=d.citationGroups!==undefined;
 const hasConsolidatedSources=sources.some(s=>present(s,'sourceId')||present(s,'citationDetails'));
 need(profile==='grouped'||(!consolidated&&!hasConsolidatedSources),'Consolidated metadata requires grouped profile');
 need(consolidated||!hasConsolidatedSources,'Consolidated source details require group definitions');
 if(profile!=='scholarly-v1'){
  need(d.notes===undefined&&d.citationNamespace===undefined&&d.citationBibliography===undefined,'Scholarly fields require scholarly-v1');
  need(sources.every(s=>scholarlyKeys.every(k=>!present(s,k))),'Scholarly source metadata requires scholarly-v1');
  if(profile==='legacy'){need(sources.every(s=>!present(s,'citationGroup')),'Group metadata requires grouped profile');return {profile}}
  const groups=groupSources(sources);
  return {profile,consolidated,groups:consolidated?consolidatedGroups(d,groups):groups};
 }
 need(sources.length>0&&sources.every(s=>!present(s,'citationGroup')),'Mixed citation profiles');
 const namespace=d.citationNamespace??d.slug;
 need(idOK(namespace),'Valid article/chapter citation namespace required');
 need(d.citationBibliography===undefined||typeof d.citationBibliography==='boolean','Invalid bibliography flag');
 const authorities=new Map();
 for(const s of sources){
  need(nonempty(s.title)&&urlOK(s.url)&&['primary','secondary'].includes(s.kind),'Invalid authority source');
  checkAuthority(s);
  const a=authorities.get(s.authorityId);
  if(a){need(metadataKey(a.source)===metadataKey(s),'Conflicting metadata for authority '+s.authorityId);need(!a.sources.some(x=>x.url===s.url&&x.kind===s.kind&&x.pinpoint===s.pinpoint),'Duplicate authority manifestation');a.sources.push(s)}
  else authorities.set(s.authorityId,{source:s,sources:[s]});
 }
 need(Array.isArray(d.notes)&&d.notes.length>0,'Scholarly notes required');
 const notes=new Map(),used=new Set();
 for(const n of d.notes){
  need(idOK(n.id)&&!notes.has(n.id),'Invalid or duplicate note definition');
  need(Array.isArray(n.uses)&&n.uses.length>0,'Each note needs an authority use');
  need(n.qualifier===undefined||nonempty(n.qualifier),'Invalid note qualifier');
  for(const u of n.uses){
   need(authorities.has(u.authorityId),'Unknown authority '+u.authorityId);
   need(u.locator&&locatorTypes.includes(u.locator.type)&&nonempty(u.locator.value),'A reviewed locator (or whole-work reason) is required');
   need(u.signal===undefined||signals.includes(u.signal),'Unknown citation signal');
   need(u.qualifier===undefined||nonempty(u.qualifier),'Invalid citation qualifier');
   used.add(u.authorityId);
  }
  notes.set(n.id,n);
 }
 for(const [id,a] of authorities)need(used.has(id)||a.source.furtherReading===true,'Unreferenced authority '+id);
 return {profile,namespace,authorities,notes};
}
export function resolveNotes(model,occurrences){
 need(model.profile==='scholarly-v1','Expected scholarly profile');
 need(Array.isArray(occurrences)&&occurrences.length===model.notes.size&&new Set(occurrences).size===occurrences.length,'Missing, duplicate or orphan note occurrence');
 const first=new Map();
 return occurrences.map((id,i)=>{
  const n=model.notes.get(id);need(n,'Unknown note '+id);
  const number=i+1;
  return {...n,number,anchor:'rr-note-'+model.namespace+'-'+id,back:'rr-ref-'+model.namespace+'-'+id,uses:n.uses.map(u=>{
   const a=model.authorities.get(u.authorityId),previous=first.get(u.authorityId);
   if(!previous)first.set(u.authorityId,{id,number});
   return {...u,authority:a,first:previous&&previous.id!==id?previous:null};
  })};
 });
}
export function expandGroups(value,max){
 need(/^\d+(?:\s*(?:,|–|-)\s*\d+)*$/.test(value),'Invalid numeric citation '+value);
 const out=[];
 for(const part of value.split(',')){
  const ends=part.trim().split(/\s*[–-]\s*/).map(Number);
  need(ends.length<=2&&ends.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=max),'Unresolved or invalid group '+part);
  const [a,b=a]=ends;need(b>=a,'Descending group range');
  for(let n=a;n<=b;n++)out.push(n);
 }
 return out;
}
const plain=text=>({text:String(text),italic:false});
const ital=text=>({text:String(text),italic:true});
const join=(...parts)=>parts.flat().filter(x=>x!==undefined&&x!==null&&x!=='').map(x=>typeof x==='object'?x:plain(x));
const comma=(...parts)=>parts.filter(Boolean).join(', ');
const parent=s=>s?' ('+s+')':'';
export function authorityParts(s,short=false){
 const d=s.citationData,t=s.title,caseType=s.authorityType==='judgment',italTitle=['judgment','book','report','dataset'].includes(s.authorityType);
 if(short)return [italTitle?ital(d.shortTitle??t):plain(d.shortTitle??t)];
 switch(s.authorityType){
 case 'judgment':return join(ital(t),', ',comma(d.neutralCitation,d.citation,d.caseNumber),parent(comma(d.court,dateLabel(d.decisionDate))));
 case 'legislation':return join(t,parent(d.actNumber?'Act '+d.actNumber:''),d.jurisdiction==='India'?'':', '+d.jurisdiction);
 case 'instrument':return join(comma(d.author,t,d.identifier,dateLabel(d.date),d.gazette));
 case 'book':return join(d.author+', ',ital(t),parent(comma(d.edition,d.publisher,d.year,d.volume)));
 case 'chapter':return join(d.author+', ‘'+t+'’ in '+d.editor+' (ed.), ',ital(d.bookTitle),parent(comma(d.edition,d.publisher,d.year)),', '+d.firstPage);
 case 'journal':return join(d.author+', ‘'+t+'’ ('+d.year+') '+d.volume+' ',ital(d.journal),d.issue?'('+d.issue+')':'',' '+d.firstPage,d.doi?', DOI '+d.doi:'');
 case 'report':return join(d.author+', ',ital(t),parent(comma(d.identifier,dateLabel(d.date)||d.year)));
 case 'web':return join(d.author+', ‘'+t+'’',parent(comma(d.site,dateLabel(d.date)||'n.d.')),', accessed '+dateLabel(d.accessed));
 case 'newspaper':return join(d.author+', ‘'+t+'’, ',ital(d.site),parent(dateLabel(d.date)));
 case 'treaty':return join(comma(t,d.identifier,dateLabel(d.date),d.series));
 case 'dataset':return join(d.author+', ',ital(t),parent(comma(d.version,dateLabel(d.date))),', accessed '+dateLabel(d.accessed));
 default:return join(d.fullCitation);
 }
}
const labels={paragraph:'para',paragraphs:'paras',section:'s.',sections:'ss.',article:'art.',articles:'arts.',page:'p.',pages:'pp.',clause:'cl.',clauses:'cls.',rule:'r.',rules:'rr.',heading:'heading',table:'table'};
export function locatorText(l){return l.type==='whole'?'whole work ('+l.value+')':labels[l.type]+' '+l.value}
