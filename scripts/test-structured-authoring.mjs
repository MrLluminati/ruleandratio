import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canStructure,structuredSource,structuredFields,subjects} from '../studio/structured-authoring.mjs';
import {visualBody,authoringClient} from '../studio/visual-authoring.mjs';
import {studioLayout} from '../studio/editorial-ui.mjs';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {publicCandidate} from '../studio/release-contract.mjs';
import {parseDocument} from 'yaml';
import {analyzeSeo,suggestSeoLinks} from '../studio/seo-analysis.mjs';
const raw='---\r\ntitle: Test article\r\ndescription: Test description\r\nslug: stable-note\r\ntype: research\r\nauthor: Test author\r\njurisdiction: India\r\nareas: [general, constitutional-law]\r\nstatuteRefs:\r\n  - act: constitution-of-india\r\n    provision: article-14\r\nsources:\r\n  - title: Constitution\r\n    url: https://example.invalid/constitution\r\n    kind: primary\r\n    pinpoint: Article 14\r\ndraft: true\r\n---\r\n\r\n## Test body\r\n\r\nReviewed text.\r\n';
function form(draft=null){
 const d=draft?.data??{},f=new URLSearchParams({mode:'structured',title:d.title??'New article',description:d.description??'Description',slug:d.slug??'new-article',type:d.type??'education',author:d.author??'Test author',authorType:d.authorType??'Person',jurisdiction:d.jurisdiction??'India',body:draft?.body??'New body'});
 if(!draft)f.set('kind','article');
 for(const a of d.areas??['general'])f.set('subject-'+a,'yes');
 for(let i=0;i<Math.min(100,(d.sources?.length??0)+5);i++){const s=d.sources?.[i]??{};for(const k of ['title','url','kind','pinpoint'])f.set('authority-'+i+'-'+k,s[k]??(k==='kind'?'primary':''))}
 return f;
}
test('structured taxonomy matches the public legal subject registry',()=>{
 const text=readFileSync(new URL('../src/data/areas.ts',import.meta.url),'utf8'),keys=[...text.matchAll(/slug:'([^']+)',title:'([^']+)'/g)].map(m=>[m[1],m[2]]);
 assert.deepEqual(Object.entries(subjects),keys);
});
test('structured create builds draft-only Markdown and validates source rows',async()=>{
 const f=form();
 f.set('authority-0-title','Primary source');f.set('authority-0-url','https://example.invalid/law');f.set('authority-0-pinpoint','Section 1');
 const draft=await inspectDraft('article',structuredSource(f,{kind:'article'}));
 assert.equal(draft.data.draft,true);assert.equal(draft.data.authorType,'Person');assert.equal(draft.sources.length,1);assert.equal(draft.sources[0].pinpoint,'Section 1');
 for(const [key,value] of [['draft','false'],['reviewer','Fake'],['raw','fake'],['subject-invented','yes'],['authority-0-url','javascript:alert(1)'],['authority-0-url','https://user:secret@example.invalid'],['authority-0-title',''],['slug','../escape'],['type','judgment']]){
  const bad=new URLSearchParams(f);bad.set(key,value);assert.throws(()=>structuredSource(bad,{kind:'article'}));
 }
 assert.throws(()=>structuredSource(f,{kind:'judgment'}));
 assert.match(structuredFields(),/name="subject-constitutional-law"/);
});
test('structured edit preserves exact no-op bytes, unrelated metadata and source order',async()=>{
 const draft=await inspectDraft('article',raw),f=form(draft);
 f.set('body',draft.body.replace(/\r\n/g,'\n'));
 assert.equal(structuredSource(f,{kind:'article',draft,raw}),raw);
 f.set('title','Updated title');
 const next=await inspectDraft('article',structuredSource(f,{kind:'article',draft,raw}));
 assert.equal(next.data.title,'Updated title');assert.equal(next.data.slug,draft.data.slug);assert.deepEqual(next.data.statuteRefs,draft.data.statuteRefs);assert.deepEqual(next.data.sources,draft.data.sources);assert.deepEqual(next.data.areas,draft.data.areas);assert.equal(next.body,draft.body);assert.notEqual(next.hash,draft.hash);
 f.set('authority-0-remove','yes');assert.equal((await inspectDraft('article',structuredSource(f,{kind:'article',draft,raw}))).sources.length,0);
 f.set('slug','different');assert.throws(()=>structuredSource(f,{kind:'article',draft,raw}));
 assert.equal(canStructure('judgment',draft),false);assert.equal(canStructure('statute',draft),false);
 assert.equal(canStructure('article',{...draft,data:{...draft.data,sources:[{...draft.data.sources[0],extra:'preserve me'}]}}),false);
 assert.equal(canStructure('article',{...draft,data:{...draft.data,areas:['unknown']}}),false);
});

test('dynamic authority rows accept sparse new indices, enforce 100 slots and preserve existing rows',async()=>{
 const f=form();
 for(let i=0;i<5;i++)for(const k of ['title','url','kind','pinpoint'])f.delete('authority-'+i+'-'+k);
 const add=(i)=>{for(const [k,v] of Object.entries({title:'Source '+i,url:'https://example.invalid/'+i,kind:'primary',pinpoint:'Paragraph '+i}))f.set('authority-'+i+'-'+k,v)};
 for(const i of [0,2,4,6,8,99])add(i);
 const result=await inspectDraft('article',structuredSource(f,{kind:'article'}));
 assert.equal(result.sources.length,6);assert.equal(result.sources[5].title,'Source 99');
 f.set('authority-100-title','Too many');assert.throws(()=>structuredSource(f,{kind:'article'}));f.delete('authority-100-title');
 f.delete('authority-99-url');assert.throws(()=>structuredSource(f,{kind:'article'}));
 const draft=await inspectDraft('article',raw),edit=form(draft);
 for(const k of ['title','url','kind','pinpoint'])edit.delete('authority-0-'+k);
 assert.throws(()=>structuredSource(edit,{kind:'article',draft,raw}),'Missing existing row must not remove its authority');
});

test('visual editor is limited to safely supported content and trusted nonce script',async()=>{
 assert.match(visualBody('## Heading\n\n**Bold** and *italic*.\n'),/data-supported="yes"/);
 for(const value of ['# Unsupported heading','![Image](https://example.invalid/a.png)','<script>alert(1)</script>','| A | B |\n|:---|---:|\n| 1 | 2 |','- Item\n  - Nested','`code`']){
  const html=visualBody(value);assert.match(html,/data-supported="no"/);assert.doesNotMatch(html,/<script>/);
 }
 assert.match(visualBody('| A | B |\n|---|---|\n| 1 | 2 |'),/data-supported="yes"/);
 assert.match(visualBody('~~Deleted~~'),/<s>Deleted<\/s>/);
 assert.match(structuredFields(),/data-subject-search/);
 assert.doesNotThrow(()=>new Function('('+authoringClient+')'));
 assert.doesNotMatch(authoringClient,/<\/script/i);
 const response=studioLayout('Editor',visualBody('Text'),200,{client:authoringClient});
 const html=await response.text(),nonce=html.match(/<script nonce="([a-f0-9]+)">/)?.[1];
 assert.ok(nonce);assert.ok(response.headers.get('content-security-policy').includes("script-src 'nonce-"+nonce+"'"));
 assert.doesNotMatch(studioLayout('Other','Content').headers.get('content-security-policy'),/script-src/);
});

test('SEO overrides are revision-bound, optional, validated and removable',async()=>{
 const draft=await inspectDraft('article',raw),f=form(draft);
 const values={title:'Search title',description:'Search summary',focusKeyword:'constitutional law',socialTitle:'Social headline',socialDescription:'Social summary'};
 for(const [k,v] of Object.entries(values))f.set('seo-'+k,v);
 f.set('seo-noindex','yes');
 const edited=structuredSource(f,{kind:'article',draft,raw}),next=await inspectDraft('article',edited);
 assert.deepEqual(next.data.seo,{...values,noindex:true});
 assert.equal(next.data.title,draft.data.title);assert.equal(next.data.description,draft.data.description);
 assert.notEqual(next.hash,draft.hash);
 const candidate=publicCandidate({kind:'article'},next,{created_at:1700000000},{reviewerName:'Synthetic reviewer'},1700000000);
 const published=parseDocument(candidate.split('---\n')[1]).toJS();
 assert.deepEqual(published.seo,next.data.seo);assert.equal(published.draft,false);
 const same=form(next);for(const [k,v] of Object.entries(values))same.set('seo-'+k,v);same.set('seo-noindex','yes');
 assert.equal(structuredSource(same,{kind:'article',draft:next,raw:edited}),edited);
 for(const [key,value] of [['seo-title','x'.repeat(121)],['seo-description','x'.repeat(321)],['seo-noindex','false'],['seo-canonical','https://evil.invalid/']]){
  const bad=new URLSearchParams(same);bad.set(key,value);assert.throws(()=>structuredSource(bad,{kind:'article',draft:next,raw:edited}));
 }
 const partial=new URLSearchParams(same);partial.delete('seo-title');assert.throws(()=>structuredSource(partial,{kind:'article',draft:next,raw:edited}));
 for(const k of Object.keys(values))same.set('seo-'+k,'');same.delete('seo-noindex');
 const cleared=await inspectDraft('article',structuredSource(same,{kind:'article',draft:next,raw:edited}));assert.equal(cleared.data.seo,undefined);
 for(const invalid of ['seo: {noindex: "true"}','seo: {canonical: "https://evil.invalid/"}','seo: {title: ""}']){
  await assert.rejects(()=>inspectDraft('article',raw.replace('draft: true',invalid+'\r\ndraft: true')));
 }
});

test('SEO checklist is advisory, scores only applicable checks and detects phrase and hierarchy',()=>{
 const result=analyzeSeo({title:'Section 34 guide',description:'A practical explanation of Section 34 and the requirements for challenging an award.',slug:'section-34-guide',keyword:'Section 34',text:'Section 340 is not the focus. Section 34 applies.',headings:[{level:2,text:'Section 34'},{level:4,text:'Grounds'}],paragraphs:['Section 34 applies.'],links:['https://ruleandratio.in/research/existing/','/research/existing/','https://example.invalid/authority','javascript:alert(1)'],referenceCount:2,noindex:true});
 const check=label=>result.checks.find(c=>c.label===label);
 assert.equal(check('Focus phrase in article').status,'pass');assert.equal(check('Heading hierarchy').status,'review');
 assert.equal(check('Readability').status,'info');assert.equal(check('Article length').status,'info');
 assert.equal(check('Indexing').status,'info');assert.match(check('Indexing').detail,/exclusion requested/);
 assert.deepEqual(result.linkedPaths,['/research/existing/']);
 assert.equal(result.score,Math.round(result.passed*100/result.total));
 const absent=analyzeSeo({title:'Section 340',slug:'section-340',keyword:'Section 34',text:'Section 340'});
 assert.equal(absent.checks.find(c=>c.label==='Focus phrase in article').status,'review');
 const optional=analyzeSeo({title:'Short title',slug:'short-title'});
 assert.equal(optional.total,3);assert.equal(optional.checks.find(c=>c.label==='Focus phrase').status,'info');
});
test('suggestions use valid public catalogue paths and exclude the current article and existing links',()=>{
 const catalogue={schema:'rr.seo-catalogue.v1',articles:[
  {path:'/research/current/',title:'Section 34 current',areas:['arbitration']},
  {path:'/research/existing/',title:'Section 34 existing',areas:['arbitration']},
  {path:'/research/relevant/',title:'Section 34 relevant',areas:['arbitration']},
  {path:'/education/another/',title:'Arbitration procedure',areas:['arbitration']},
  {path:'/news/unrelated/',title:'Other news',areas:['general']},
  {path:'//evil.invalid/research/a/',title:'Section 34 invalid',areas:['arbitration']},
  {path:'/research/relevant/',title:'Duplicate',areas:['arbitration']}
 ]};
 const results=suggestSeoLinks(catalogue,{areas:['arbitration'],keyword:'Section 34',currentPath:'/research/current/',linkedPaths:['/research/existing/']});
 assert.deepEqual(results.map(r=>r.path),['/research/relevant/','/education/another/']);
 assert.throws(()=>suggestSeoLinks({schema:'unexpected',articles:[]}));
});

test('private inline markers round trip as standalone visual blocks and fail closed for release',async()=>{
 const {parseInlineDraft,blockInlineRelease}=await import('../studio/inline-draft.mjs');
 const {releaseIdentity,mediaPreparationIdentity}=await import('../studio/release-contract.mjs');
 const id='12345678-1234-4234-8234-123456789abc',key=id+':1',marker='[[rr-inline-image:'+key+']]';
 const body='First paragraph.\n\n'+marker+'\n\nSecond paragraph.\n';
 assert.deepEqual(parseInlineDraft(body),[{id,version:1,key}]);
 assert.match(visualBody(body),/data-supported="yes"/);
 assert.match(visualBody(body),/data-inline-ref="12345678-1234-4234-8234-123456789abc:1"/);
 assert.doesNotMatch(visualBody(body),/<img /,'Server-rendered marker has no unvalidated image URL');
 for(const invalid of ['text '+marker,marker+'\ntext',marker.replace(/:1\]\]$/,':0]]'),marker.replace(/:1\]\]$/,':01]]'),marker.replace('rr-inline-image','RR-INLINE-IMAGE'),Array(9).fill(marker).join('\n\n')]){
  assert.throws(()=>parseInlineDraft(invalid),undefined,'Expected invalid marker: '+invalid);
  assert.match(visualBody(invalid),/data-supported="no"/);
 }
 const base=await inspectDraft('article',raw),f=form(base);f.set('body',body);
 const draft=await inspectDraft('article',structuredSource(f,{kind:'article',draft:base,raw}));
 assert.deepEqual(draft.inlineRefs,[{id,version:1,key}]);
 assert.notEqual(draft.hash,base.hash);
 assert.throws(()=>blockInlineRelease(draft),/Inline image release is disabled/);
 assert.throws(()=>releaseIdentity({},draft,'public'),/Inline image release is disabled/);
 assert.throws(()=>releaseIdentity({},draft,'premium'),/Inline image release is disabled/);
 assert.throws(()=>publicCandidate({},draft,{}, {},0),/Inline image release is disabled/);
 assert.throws(()=>mediaPreparationIdentity({},draft),/Inline image release is disabled/);
 assert.doesNotThrow(()=>blockInlineRelease(base));
});

test('inline bindings match unique ordered asset versions and evidence matches every occurrence',async()=>{
 const {parseInlineDraft,validateInlineBinding,inlineEvidence}=await import('../studio/inline-draft.mjs');
 const id='12345678-1234-4234-8234-123456789abc',marker='[[rr-inline-image:'+id+':1]]',sha256='a'.repeat(64);
 const refs=parseInlineDraft('Intro\n\n'+marker+'\n\n'+marker+'\n\nEnd');
 const binding=[{id,sha256,version:1}];
 assert.equal(validateInlineBinding(refs,undefined),false);
 assert.equal(validateInlineBinding(refs,binding),true);
 for(const invalid of [[],[...binding,...binding],[{id,sha256,version:2}],[{id,sha256:'no',version:1}],[{id,sha256,version:1,extra:1}]])assert.throws(()=>validateInlineBinding(refs,invalid),/Invalid revision-bound/);
 for(const invalid of ['```\n\n'+marker+'\n\n```','> '+marker,'- '+marker])assert.throws(()=>parseInlineDraft(invalid));
 const asset={...binding[0],title:'Private title',alt_text:'Alt',caption:'Caption',credit:'Credit',rights_note:'Rights',mime:'image/png',bytes:64,width:1,height:1};
 const form=new URLSearchParams({'inline-confirm-0':'yes','inline-note-0':'First placement'});
 assert.throws(()=>inlineEvidence([asset,asset],form),/image 2/);
 form.set('inline-confirm-1','yes');form.set('inline-note-1','Second placement');
 const evidence=inlineEvidence([asset,asset],form);
 assert.equal(evidence.length,2);assert.equal(evidence[1].occurrence,2);assert.equal(evidence[1].sha256,sha256);assert.equal(evidence[1].rights,'Rights');assert.equal(evidence[1].note,'Second placement');
});
