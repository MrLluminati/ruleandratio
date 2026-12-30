import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parse} from 'yaml';
import MarkdownIt from 'markdown-it';
import {JSDOM} from 'jsdom';
import {validateCitationMetadata,resolveNotes,expandGroups,reviewSourceTitle} from '../src/lib/citation-core.mjs';
import {citationModel,renderCitations} from '../src/lib/citation-render.mjs';
import {citationPreview} from './editorial-cms.mjs';
import {makeItem,createReview,reviewState} from './editorial.mjs';
const parser=new MarkdownIt({html:false});
const path='src/content/articles/msmed/msme-delayed-payment-eligibility.md';
const raw=readFileSync(path,'utf8').replace(/\r\n/g,'\n'),m=raw.match(/^---\r?\n([\s\S]*?)\r?\n---([\s\S]*)$/),data=parse(m[1]),body=m[2];
const sha=s=>createHash('sha256').update(s).digest('hex');
const syntheticSource={title:'Synthetic statute',url:'https://example.invalid/act',kind:'primary',pinpoint:'Sections 1–2',authorityId:'act',authorityType:'legislation',citationData:{year:2020,jurisdiction:'India',actNumber:'1 of 2020'}};
const caseSource={title:'Synthetic case v. Test',url:'https://example.invalid/case',kind:'secondary',pinpoint:'Para 3',authorityId:'case',authorityType:'judgment',citationData:{citation:'TEST 2020 1',shortTitle:'Synthetic case'}};
const use=(authorityId,value,type='section')=>({authorityId,locator:{type,value}});
export const syntheticCitation={citationStyle:'scholarly-v1',slug:'rr-test-noindex',citationBibliography:true,sources:[syntheticSource,caseSource],notes:[{id:'again',uses:[use('case','5','paragraph')]},{id:'first',uses:[use('act','1'),use('case','3','paragraph')]}]};
export const syntheticBody='First proposition. [^first]\n\nLater proposition. [^again]\n\nLegal report year [2025] 1 SCR 610; code \x60[^literal]\x60.';
// Git checkout may use CRLF on Windows; normalize only this repository fixture.
// The production review hash still uses exact raw bytes, and remote tree readback checks exact blobs.
const priorHeader=m[1].replace(/^citationGroups:\n[\s\S]*?(?=^sources:)/m,'').replace(/^  sourceId: .+\n/gm,'').replace(/^  citationDetails: .+\n/gm,'');
test('exact B01.02 consolidation: narrative and original metadata preserved',()=>{
 assert.equal(sha(body),'ca0d3fd178feb38215690b82dfb91b151c0a34612cc3e3e39ea76e2f59bfdf99');
 assert.equal(sha(priorHeader),'8256ae9e7a2a091ac71185029b6f16157cb6a4f35b3230d120f09358761066ef');
 assert.equal(body.includes('## Sources and authorities'),false);
 const original=parse(priorHeader);
 assert.deepEqual(data.sources.map(({sourceId,citationDetails,...s})=>s),original.sources);
 assert.deepEqual(data.citationGroups.flatMap(g=>g.sourceIds),data.sources.map(s=>s.sourceId));
 assert.equal(data.sources.length,26);assert.equal(data.sources.filter(s=>s.kind==='primary').length,15);
 const r=renderCitations(data,body,parser.render(body)),dom=JSDOM.fragment(r.references);
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-group')].map(g=>g.querySelectorAll('.rr-citation-source').length),[1,1,2,1,2,3,1,1,1,1,4,2,1,2,1,2]);
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-source a')].map(a=>a.getAttribute('href')),data.sources.map(s=>s.url));
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-label')].map(x=>x.textContent),Array.from({length:16},(_,i)=>'['+(i+1)+']'));
 assert.equal(dom.querySelectorAll('ol').length,0);assert.equal(r.body,parser.render(body));
 assert.equal(r.heading,'Notes and References');assert.equal(dom.querySelectorAll('#sources-and-authorities').length,1);
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-source .pinpoint')].map(e=>e.textContent),data.sources.map(s=>s.pinpoint));
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-source')].map(e=>e.dataset.sourceId),data.sources.map(s=>s.sourceId));
 assert.equal(citationPreview(data,body).references,r.references);
});
test('legacy records and per-source review identities preserved',()=>{
 for(const [p,count] of [['msme-delayed-payments-remedies.md',14],['msmed/msmed-act-section-15.md',7],['msmed/msmed-act-section-16.md',17]]){
  const d=parse(readFileSync('src/content/articles/'+p,'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
  assert.equal(d.sources.length,count);assert.equal(renderCitations(d,'','legacy').references,null);
 }
 const old=('---'+'\n'+priorHeader+'\n---'+body).replace(/^citationStyle: grouped\n/m,'').replace(/^- title: (.+)\n  citationGroup: (\d+)$/gm,(_,title,n)=>'- title: '+n+'. '+title).replace('draft: false','draft: true');
 const migrated=raw.replace('draft: false','draft: true');
 const a=makeItem(path,old,'article'),b=makeItem(path,migrated,'article');
 assert.deepEqual(a.sources.map(s=>s.key),b.sources.map(s=>s.key));assert.equal(reviewState(b,createReview(a)).status,'stale');
 assert.equal(reviewSourceTitle(data,data.sources[7]),'6. 2 July 2021 OM');
});
test('group validation rejects invalid metadata and unresolved citations',()=>{
 for(const group of [0,-1,1.5,'1',Number.MAX_SAFE_INTEGER+1,undefined]){
  const d=structuredClone(data);d.sources[0].citationGroup=group;assert.throws(()=>validateCitationMetadata(d),/RR-CITE/);
 }
 for(const mutate of [d=>d.sources[0].title='1. duplicate',d=>d.sources[1].citationGroup=3,d=>delete d.citationStyle,d=>d.sources[0].authorityId='x',d=>d.sources[0].url='javascript:alert(1)']){const d=structuredClone(data);mutate(d);assert.throws(()=>validateCitationMetadata(d),/RR-CITE/)}
 assert.deepEqual(expandGroups('1, 3–5',16),[1,3,4,5]);
 for(const v of ['2–1','17','0','1–999999999999999999999','1, x'])assert.throws(()=>expandGroups(v,16),/RR-CITE/);
 assert.throws(()=>citationModel(data,body.replaceAll('[16]','[17]')),/RR-CITE/);
 assert.throws(()=>citationModel(data,body.replaceAll('[16]','')),/unreferenced/i);
});
test('scholarly notes resolve occurrence order, repeat authority, pinpoints and namespaced anchors',()=>{
 const d=syntheticCitation,r=renderCitations(d,syntheticBody,parser.render(syntheticBody)),html=JSDOM.fragment(r.body+r.references);
 assert.deepEqual([...html.querySelectorAll('.rr-note-marker a')].map(a=>a.textContent),['1','2']);
 assert.equal(html.querySelectorAll('.rr-citation-note').length,2);assert.equal(html.querySelectorAll('.rr-note-return').length,2);
 assert.equal(html.querySelectorAll('.rr-citation-note')[0].querySelectorAll('.rr-note-use').length,2);
 assert.match(html.querySelectorAll('.rr-citation-note')[1].textContent,/\(n 1\), para 5/);
 assert.equal(html.querySelector('code').textContent,'[^literal]');
 assert.match(html.textContent,/\[2025\] 1 SCR 610/);
 for(const a of html.querySelectorAll('a[href^="#"]'))assert.ok(html.querySelector('[id="'+a.getAttribute('href').slice(1)+'"]'));
 assert.equal(html.querySelectorAll('.rr-bibliography').length,2);assert.equal(html.querySelectorAll('.rr-bibliography .pinpoint').length,0);
 assert.equal(citationPreview(d,syntheticBody).references,r.references);
 const other=renderCitations({...d,citationNamespace:'chapter-two'},syntheticBody,parser.render(syntheticBody));
 assert.match(other.references,/rr-note-chapter-two-first/);
});
test('scholarly rejects malformed graph, missing locators, unsafe URL, duplicate and orphan notes',()=>{
 for(const mutate of [d=>d.notes.push(d.notes[0]),d=>d.notes[0].uses[0].authorityId='missing',d=>delete d.notes[0].uses[0].locator,d=>d.sources[0].url='javascript:alert(1)',d=>d.sources[0].citationGroup=1,d=>d.sources.push({...caseSource,authorityId:'unused'}),d=>d.citationStyle='future']){
  const d=structuredClone(syntheticCitation);mutate(d);assert.throws(()=>citationModel(d,syntheticBody),/RR-CITE/);
 }
 for(const b of [syntheticBody+' [^first]',syntheticBody.replace('[^again]','[^unknown]'),syntheticBody.replace('[^again]',''),syntheticBody.replace('Later proposition. [^again]','## [^again]')])assert.throws(()=>citationModel(syntheticCitation,b),/RR-CITE/);
 const d=structuredClone(syntheticCitation);d.notes[0].qualifier='<script>alert(1)</script>';
 const r=renderCitations(d,syntheticBody,parser.render(syntheticBody));
 assert.match(r.references,/&lt;script&gt;/);assert.doesNotMatch(r.references,/<script>/);
 assert.throws(()=>renderCitations(syntheticCitation,syntheticBody,'<p>Missing markers</p>'),/RR-CITE/);
});

test('consolidated citations preserve manual-only case citations, dates and evidence',()=>{
 const r=renderCitations(data,body,parser.render(body)),dom=JSDOM.fragment(r.references);
 const expected={1:['Qualified prior text evidence.','qualified dated official consolidation'],6:['Official-host readable June 2024 text (opening paragraph) expressly confirms the restriction and includes the July 2021 memorandum; September 2021 text evidence inherited; original bytes not authenticated. RBI FAQ corroborates the limited-purpose policy.','Paragraphs 2–6; official-host text','Paragraph 2; inherited text evidence, original not authenticated','Opening paragraph; official-host readable text, original bytes not authenticated'],8:['Silpi Industries v. Kerala State Road Transport Corporation','(2021) 18 SCC 790','[2021] 3 SCR 1044','2021 INSC 314','paragraph 26'],9:['Gujarat State Civil Supplies Corporation Ltd. v. Mahakali Foods Pvt. Ltd. (Unit 2)','(2023) 6 SCC 401','2022 INSC 1140','paragraphs 33–34, conclusion (vi)'],11:['2025 INSC 54','[2025] 1 SCR 610','pp. 647–648','paragraphs 26.1–30','Jagtap tagging order','9 September 2025','use readable reproductions where inaccessible'],12:['25 February 2026','15 April 2026','W.P.(C) 12308/2023','LPA 267/2026','later status not certified'],13:['Pages 2–3 text and page images checked; saving provision corroborated by text reproduction.','original bytes not authenticated'],16:['not relied on as operative precedent','Listing is evidence of an application, not a recall order; no verified disposition.','p. 1368, items 220–221']};
 for(const [n,parts] of Object.entries(expected))for(const part of parts)assert.ok(dom.querySelector('#citation-'+n).textContent.includes(part),n+' missing '+part);
 assert.equal(dom.querySelectorAll('.rr-group-qualifier').length,4);
 assert.equal(citationPreview(data,body).heading,r.heading);
 assert.equal(citationPreview(data,body).references,r.references);
 assert.equal(dom.querySelectorAll('.rr-citation-source a').length,26);
});
test('consolidated graph rejects invalid identities, order and data, keeps old grouped profile',()=>{
 for(const mutate of [
  d=>d.citationGroups.pop(),d=>d.citationGroups[0].number=2,d=>d.citationGroups[0].sourceIds=['missing'],d=>d.citationGroups[0].sourceIds.push(d.citationGroups[0].sourceIds[0]),d=>d.citationGroups[2].sourceIds.reverse(),d=>d.sources[1].sourceId=d.sources[0].sourceId,d=>delete d.sources[0].sourceId,d=>delete d.citationGroups,d=>d.sources[11].citationDetails.caseLabel='wrong',d=>d.sources[18].citationDetails.decisionDate='2026-02-31',d=>d.citationGroups[0].qualifier='',d=>d.citationStyle='legacy'
 ]){const d=structuredClone(data);mutate(d);assert.throws(()=>validateCitationMetadata(d),/RR-CITE/)}
 const legacy=parse(priorHeader);assert.equal(validateCitationMetadata(legacy).consolidated,false);
 assert.equal(renderCitations(legacy,body,parser.render(body)).heading,'Sources and references');
 const d=structuredClone(data);d.citationGroups[0].qualifier='<script>alert(1)</script>';d.sources[11].citationDetails.reportedCitations=['<img src=x onerror=alert(1)>'];
 const r=renderCitations(d,body,parser.render(body));assert.doesNotMatch(r.references,/<script>|<img src=x/);assert.match(r.references,/&lt;script&gt;/);
});
test('canonical profiles reject manual duplicate reference sections without deleting prose',()=>{
 for(const title of ['Sources and authorities','Sources & references','Notes and References','Bibliography','Table of cases','References','Notes']){
  const extra='\n\n## '+title+'\n\n1. [An authority](https://example.invalid/authority)\n';
  assert.throws(()=>citationModel(data,body+extra),/Manual reference section/);
  assert.throws(()=>citationModel(syntheticCitation,syntheticBody+extra),/Manual reference section/);
 }
 const discussion=body+'\n\n## Sources of statutory eligibility\n\nA substantive discussion.';
 assert.equal(renderCitations(data,discussion,parser.render(discussion)).body,parser.render(discussion));
 assert.throws(()=>renderCitations(data,body,parser.render(body)+'<h2 id="sources-and-authorities">Conflicting anchor</h2>'),/Conflicting canonical reference anchor/);
});
