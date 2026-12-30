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
test('exact B01.02 migration: unchanged body and exactly reversible metadata',()=>{
 assert.equal(sha(body),'4191255db5f6e63452f4426026ae2511044332df2edde5c27a3165a94adc1556');
 const reconstructed=raw.replace(/^citationStyle: grouped\n/m,'').replace(/^- title: (.+)\n  citationGroup: (\d+)$/gm,(_,title,n)=>'- title: '+n+'. '+title);
 assert.equal(sha(reconstructed),'7822e3ef0958fe27e0e7304f3fcfd32ff4781ee9cb7d3fdce73def6ee258b9b0');
 const r=renderCitations(data,body,parser.render(body)),dom=JSDOM.fragment(r.references);
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-group')].map(g=>g.querySelectorAll('.rr-citation-source').length),[1,1,2,1,2,3,1,1,1,1,4,2,1,2,1,2]);
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-source a')].map(a=>a.getAttribute('href')),data.sources.map(s=>s.url));
 assert.deepEqual([...dom.querySelectorAll('.rr-citation-label')].map(x=>x.textContent),Array.from({length:16},(_,i)=>'['+(i+1)+']'));
 assert.equal(dom.querySelectorAll('ol').length,0);assert.equal(r.body,parser.render(body));
 assert.equal(citationPreview(data,body).references,r.references);
});
test('legacy records and per-source review identities preserved',()=>{
 for(const [p,count] of [['msme-delayed-payments-remedies.md',14],['msmed/msmed-act-section-15.md',7],['msmed/msmed-act-section-16.md',17]]){
  const d=parse(readFileSync('src/content/articles/'+p,'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
  assert.equal(d.sources.length,count);assert.equal(renderCitations(d,'','legacy').references,null);
 }
 const old=raw.replace(/^citationStyle: grouped\n/m,'').replace(/^- title: (.+)\n  citationGroup: (\d+)$/gm,(_,title,n)=>'- title: '+n+'. '+title).replace('draft: false','draft: true');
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
