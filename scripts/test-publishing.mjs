import assert from 'node:assert/strict';
import {load} from './html-dom.mjs';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {testSearch} from './test-search.mjs';
import {assertMsmeLock,testIsolatedMsmeFixture} from './test-msme-lock.mjs';
import {publisher,policy,services,activeServiceDisclosures,trustLinks,revisions,membershipDisclosure} from '../src/lib/trust-policy.mjs';
assert.equal(policy.contactFormEnabled,false);
assert.equal(publisher.profileVerified,false);
assert.equal(policy.minimumReviewScore,90);
assert.equal(policy.correspondenceMonths,12);
assert.deepEqual(activeServiceDisclosures().map(s=>s.id),['cloudflare-hosting','cloudflare-analytics','gmail']);
for(const id of ['google-analytics','google-tag-manager','google-adsense'])assert.equal(services.find(s=>s.id===id)?.status,'planned');
assert.equal(policy.grievanceTargetDays,30);
assert.equal(policy.publicMembershipsEnabled,false);
assert.equal(policy.paidSubscriptionsEnabled,false);
assert.equal(membershipDisclosure(),'Public memberships are not offered. Paid subscriptions are not offered.');
assert.equal(membershipDisclosure({publicMembershipsEnabled:true,paidSubscriptionsEnabled:false}),'Public memberships are offered. Paid subscriptions are not offered.');
assert.deepEqual(Object.keys(revisions).sort(),['disclaimer','editorial','privacy']);
for(const record of Object.values(revisions))assert.equal(record.effectiveDate,'2026-12-30','Owner-authorized policy date; not a deployment timestamp');
assert.throws(()=>activeServiceDisclosures([{id:'missing',name:'Missing',status:'active'}]),/requires approved disclosure/);
assert.throws(()=>activeServiceDisclosures([{id:'http',name:'HTTP',status:'active',disclosure:'Test',url:'http://example.invalid'}]),/requires approved disclosure/);
assert.throws(()=>activeServiceDisclosures([{id:'bad',name:'Bad',status:'unknown'}]),/Invalid service registry/);
assert.throws(()=>activeServiceDisclosures([services[0],services[0]]),/Invalid service registry/);
assert.deepEqual(activeServiceDisclosures([{id:'future',name:'Future',status:'planned'}]),[]);
assert.equal(activeServiceDisclosures([{id:'new',name:'New service',status:'active',disclosure:'Example disclosure',url:'https://example.invalid/privacy'}]).length,1);
import {articleMetadataDate} from '../src/lib/article-seo.mjs';
assert.equal(articleMetadataDate(new Date('2020-01-02')),'2020-01-02');
assert.equal(articleMetadataDate(new Date('2020-01-02T13:15:00+05:30')),'2020-01-02T07:45:00.000Z');
import {spawnSync} from 'node:child_process';
import sharp from 'sharp';
import {parse,stringify} from 'yaml';
import {createDerivatives,digest} from './media-derivatives.mjs';
import {inspectImage} from '../studio/media-workspace.mjs';

const root='src/content/articles';
const fixture=mkdtempSync(join(root,'rr-test-'));
const statuteFixture=join('src/content/statutes','rr-test-act.json');
assert.ok(!existsSync(statuteFixture),'Refusing to overwrite existing statute');
const statute={
  "slug": "rr-test-act",
  "title": "RR TEST STATUTE",
  "jurisdiction": "TEST ONLY",
  "areas": [
    "msme-law"
  ],
  "reviewer": "Synthetic test reviewer",
  "reviewedAt": "2020-01-02",
  "status": "uncertain",
  "source": {
    "title": "Synthetic statute source",
    "url": "https://example.invalid/act"
  },
  "coverage": "selected-provisions",
  "draft": false,
  "chapters": [
    {
      "slug": "chapter-one",
      "label": "Chapter I",
      "title": "Synthetic chapter"
    }
  ],
  "provisions": [
    {
      "slug": "section-1",
      "number": "1",
      "kind": "section",
      "heading": "Synthetic provision",
      "commentary": "RR TEST ORIGINAL COMMENTARY — fixture only.",
      "chapter": "chapter-one",
      "versions": [
        {
          "id": "original",
          "effectiveFrom": "2018-01-01",
          "effectiveUntil": "2019-01-01",
          "text": "RR TEST ORIGINAL TEXT",
          "source": {
            "title": "Original fixture",
            "url": "https://example.invalid/original"
          }
        },
        {
          "id": "revised",
          "effectiveFrom": "2019-01-01",
          "text": "RR TEST REVISED TEXT",
          "source": {
            "title": "Amendment fixture",
            "url": "https://example.invalid/amendment"
          },
          "amendmentIds": [
            "revision"
          ]
        }
      ]
    }
  ],
  "instruments": [{"slug":"test-rule","title":"RR TEST STATE RULE","kind":"rule","jurisdiction":"TEST STATE","description":"Synthetic rule, not law.","source":{"title":"Synthetic rule source","url":"https://example.invalid/rule","pinpoint":"Rule 1"},"issuedOn":"2019-01-01","effectiveFrom":"2019-01-01","provisionSlugs":["section-1"]}],
  "amendments": [
    {
      "slug": "revision",
      "title": "RR TEST AMENDMENT",
      "description": "Synthetic amendment, not law.",
      "effectiveDate": "2019-01-01",
      "source": {
        "title": "Amendment fixture",
        "url": "https://example.invalid/amendment"
      },
      "affectedProvisions": [
        "section-1"
      ]
    }
  ]
};
const npm=process.platform==='win32'?'npm.cmd':'npm';
// Reserved example-domain fixture; no account endpoint is contacted.
const accountFixture='https://account.example.com';
const build=(launch=false,accountLinks=false)=>spawnSync(npm,['run','build'],{stdio:'inherit',shell:process.platform==='win32',env:{...process.env,PUBLIC_RR_INDEXING:launch?'true':'false',PUBLIC_RR_SITE_URL:launch?'https://example.invalid':'',PUBLIC_RR_ACCOUNT_LINKS:accountLinks?'true':'false',PUBLIC_RR_ACCOUNT_ORIGIN:accountLinks?accountFixture:''}});
function assertPublicHeaders(){
 const source=readFileSync('public/_headers','utf8').replace(/\r\n/g,'\n');
 assert.equal(readFileSync('dist/_headers','utf8').replace(/\r\n/g,'\n'),source,'Pages headers must reach the static build');
 const blocks=source.trim().split(/\n\s*\n/).map(block=>block.split('\n'));
 assert.deepEqual(blocks.map(block=>block[0]),['/*','/rr-seo-catalogue.json','/media/*']);
 const expectedGlobal=['  X-Content-Type-Options: nosniff','  X-Frame-Options: DENY','  Referrer-Policy: strict-origin-when-cross-origin','  Permissions-Policy: camera=(), microphone=(), geolocation=()','  Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; frame-src 'none''];
 assert.deepEqual(blocks[0].slice(1),expectedGlobal);
 assert.deepEqual(blocks[1].slice(1),['  Access-Control-Allow-Origin: https://admin-staging.ruleandratio.in','  Cache-Control: public, max-age=300']);
 assert.deepEqual(blocks[2].slice(1),['  Cache-Control: public, max-age=31536000, immutable, no-transform']);
 assert.doesNotMatch(source,/^\s*(?:Strict-Transport-Security|Content-Security-Policy|Report-To|Reporting-Endpoints):/im,'Do not override edge HSTS, enforce CSP, or add report collection');
}
function expectBuild(success,launch=false,accountLinks=false){
 const result=build(launch,accountLinks);
 if(result.error)throw result.error;
 if(result.status===null)throw new Error('Build terminated: '+result.signal);
 assert.equal(result.status===0,success,success?'Build must succeed':'Invalid publication must fail validation');
 if(success){assertMsmeLock('dist');assertPublicHeaders();}
}
const html=path=>readFileSync(join('dist',path,'index.html'),'utf8');
const sectionSlugs=['news','judgments','bare-acts','procedures','areas-of-law','research','education','institutions','tools'];
function htmlRoutes(dir='dist',prefix='/'){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?htmlRoutes(join(dir,e.name),prefix+e.name+'/'):e.name.endsWith('.html')?[prefix+(e.name==='index.html'?'':e.name)]:[]).sort()}
const routeMarkup=route=>html(route.replace(/^\/|\/$/g,''));
const indexable=route=>!load(routeMarkup(route))('meta[name="robots"]').attr('content').includes('noindex');
// Real reviewed publication, not a synthetic article. Read approved metadata from source
// so publication-date changes do not require changing test expectations.
const section16Source=readFileSync(join(root,'msmed','msmed-act-section-16.md'),'utf8');
const section16Front=section16Source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
assert.ok(section16Front,'Section 16 front matter missing');
const section16=parse(section16Front[1]);
assert.equal(section16.draft,false);
const section16Route='/education/'+section16.slug+'/';
const section16Links=['/education/msmed-act-section-15/','/education/msme-delayed-payments-remedies/','/tools/msme-interest-calculator/'];
function assertCitations(launch){
 const d=parse(readFileSync(join(root,'msmed','msme-delayed-payment-eligibility.md'),'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
 const route='/education/'+d.slug+'/', $=load(routeMarkup(route));
 assert.deepEqual($('#sources .rr-citation-label').toArray().map(e=>$(e).text()),Array.from({length:16},(_,i)=>'['+(i+1)+']'));
 assert.deepEqual($('#sources .rr-citation-source a').toArray().map(e=>$(e).attr('href')),d.sources.map(s=>s.url));
 assert.deepEqual($('#sources .rr-citation-source .pinpoint').toArray().map(e=>$(e).text()),d.sources.map(s=>s.pinpoint));
 assert.equal($('#sources ol').length,0);
 assert.equal($('#sources').length,1);assert.equal($('#source-title').text(),'Notes and References');
 assert.equal($('#sources-and-authorities').length,1);assert.equal($('.article-body #sources-and-authorities').length,0);
 assert.equal($('.article-toc a[href="#sources"]').length,1);assert.equal($('.article-toc a[href="#sources-and-authorities"]').length,0);
 assert.equal($('#sources .rr-group-qualifier').length,4);
 assert.match($('#citation-8').text(),/\(2021\) 18 SCC 790/);assert.match($('#citation-9').text(),/\(2023\) 6 SCC 401/);
 for(const [slug,count] of [['msme-delayed-payments-remedies',14],['msmed-act-section-15',7],['msmed-act-section-16',17]]){
  const legacy=load(routeMarkup('/education/'+slug+'/'));assert.equal(legacy('#sources > ol > li').length,count);assert.equal(legacy('#sources .rr-citation-label').length,0);
 }
 assert.equal(indexable(route),launch);
 if(launch){assert.equal($('link[rel="canonical"]').attr('href'),'https://example.invalid'+route);for(const f of ['sitemap.xml','rss.xml','llms.txt'])assert.ok(readFileSync('dist/'+f,'utf8').includes('https://example.invalid'+route))}
}
function assertSection16(launch){
 const $=load(routeMarkup(section16Route)),canonical='https://example.invalid'+section16Route;
 assert.equal($('.article-header h1').text(),section16.title);
 assert.equal($('.article-header .byline').text().includes(section16.reviewer),true);
 assert.equal($('.publication-meta time').first().attr('datetime'),String(section16.publishedAt));
 assert.equal($('#sources ol li').length,section16.sources.length);
 assert.ok($('.article-body').text().includes('₹2,096.74'));
 assert.ok($('.article-body').text().includes('₹1,02,096.74'));
 assert.match($('.article-body a[href="/tools/msme-interest-calculator/"]').text(),/premium.*coming soon/i);
 assert.ok($('.article-body').text().includes('is currently unavailable'));
 assert.equal($('.article-featured-image img').attr('src'),section16.featuredImage.featured.src);
 assert.equal($('.article-featured-image img').attr('alt'),section16.featuredImage.alt);
 assert.ok($('.article-featured-image .publication-image-credit').text().includes(section16.featuredImage.credit));
 for(const href of section16Links){
  assert.ok($('.article-body a[href="'+href+'"]').length>0,'Section 16 internal link missing: '+href);
  assert.ok(existsSync(join('dist',href.slice(1),'index.html')),'Section 16 internal link target missing: '+href);
 }
 assert.equal(indexable(section16Route),launch);
 if(launch){
  assert.equal($('link[rel="canonical"]').attr('href'),canonical);
  assert.equal($('meta[property="og:image"]').attr('content'),'https://example.invalid'+section16.featuredImage.featured.src);
  assert.ok(readFileSync('dist/sitemap.xml','utf8').includes('<loc>'+canonical+'</loc>'));
  assert.ok(readFileSync('dist/rss.xml','utf8').includes('<guid isPermaLink="true">'+canonical+'</guid>'));
  assert.ok(readFileSync('dist/llms.txt','utf8').includes(']('+canonical+')'));
 }else{
  for(const name of ['sitemap.xml','rss.xml','llms.txt'])assert.ok(!existsSync(join('dist',name)),'Preview exposes '+name);
 }
 console.log('Section 16 exact article markup and discovery checks passed: '+(launch?'production-mode':'preview'));
}
let baselineRoutes,baselineCoverage;
function assertNavigation(launch,accountLinks,pages){
 const account=launch||!accountLinks?0:1;
 const active=launch?sectionSlugs.filter(s=>indexable('/'+s+'/')):sectionSlugs;
 const deferred=launch?sectionSlugs.filter(s=>!active.includes(s)):[];
 const hubRoutes=htmlRoutes().filter(route=>/^\/areas-of-law\/[a-z0-9-]+\/$/.test(route));
 const activeHubs=launch?hubRoutes.filter(indexable):hubRoutes;
 const plannedHubs=launch?hubRoutes.filter(route=>!activeHubs.includes(route)):[];
 const digestActive=launch?indexable('/news/digests/'):true;
 for(const path of pages){
  const $=load(html(path));
  const desktop=$('.editorial-nav'),mobile=$('#rr-mobile-menu .mobile-menu-links'),utility=$('.utility-bar'),footer=$('.site-footer');
  assert.equal(desktop.length,1);assert.equal(mobile.length,1);assert.equal(utility.length,1);assert.equal(footer.length,1);
  for(const nav of [desktop,mobile,footer])assert.equal(nav.find('a[href="/journal/"]').length,launch?0:1,'Journal navigation: '+path);
  for(const nav of [utility,mobile])assert.equal(nav.find('a[href="'+accountFixture+'/"]').length,account,'Account navigation: '+path);
  assert.equal($('.site-header a[href="'+accountFixture+'/"]').length,account*2);
  for(const nav of [desktop,mobile]){
   for(const route of ['/','/search/',...active.map(s=>'/'+s+'/')])assert.equal(nav.find('a[href="'+route+'"]').length,1,'Preserved active navigation: '+route+' '+path);
   for(const slug of deferred)assert.equal(nav.find('a[href="/'+slug+'/"]').length,0,'Promoted empty section: '+slug+' '+path);
   assert.equal(nav.find('a[href="/areas-of-law/#planned-coverage"]').length,launch?1:0);
  }
  for(const route of [...trustLinks.map(link=>link.href),'/search/'])assert.equal(footer.find('a[href="'+route+'"]').length,1);
  assert.equal(footer.find('a[href="/rss.xml"]').length,launch?1:0);
  if(path===''){assert.equal($('.journal-feature').length,launch?0:1);assert.equal($('a[href="/journal/"]').length,launch?0:4);}
 }
 for(const slug of ['about','editorial-policy','contact','privacy','disclaimer']){
  const $policy=load(html(slug));
  assert.equal($policy('main h1').length,1);
  assert.equal(indexable('/'+slug+'/'),launch);
  assert.equal($policy('main form').length,0,'D2 must not be enabled');
  assert.equal($policy('main [data-pagefind-body]').length,0);
  assert.equal($policy('main a[href*="/authors/"]').length,0,'Unverified professional profile');
 }
 const $privacy=load(html('privacy'));
 assert.ok($privacy('main').text().includes(policy.correspondenceMonths+' months'));
 assert.ok($privacy('main').text().includes(membershipDisclosure()));
 assert.ok($privacy('main').text().includes(policy.grievanceTargetDays+' days'));
 assert.ok(load(html('about'))('main').text().includes(publisher.fundingDisclosure));
 for(const [slug,key] of [['editorial-policy','editorial'],['privacy','privacy'],['disclaimer','disclaimer']]){
  const $revision=load(html(slug));
  const record=revisions[key];
  const notice=$revision('main .notice').first();
  assert.equal(notice.text().trim(),`Policy version ${record.version} · Effective ${record.effectiveDate}`);
  assert.equal(notice.find('time').length,1);
  assert.equal(notice.find('time').attr('datetime'),record.effectiveDate);
 }
 assert.ok($privacy('main').text().includes('Privacy Grievance Officer is '+publisher.operator));
 assert.ok($privacy('main').text().includes('one calendar month'));
 assert.ok($privacy('main').text().includes('Rule 5(9)'));
 assert.ok($privacy('main').text().includes('or any shorter applicable legal period'));
 assert.ok(load(html('contact'))('main').text().includes('Privacy Grievance Officer'));
 assert.equal($privacy('main a[href="mailto:'+publisher.email+'"]').length,1);
 assert.ok($privacy('main').text().includes('Cloudflare Web Analytics'));
 for(const name of ['Google Analytics','Google Tag Manager','Google AdSense'])assert.ok(!$privacy('main').text().includes(name),'Planned service disclosed as active: '+name);
 assert.equal(load(html('editorial-policy'))('#corrections').length,1);
 const journal=load(html('journal'));
 assert.equal(journal('h1').text(),'Journal');assert.equal(journal('meta[name="robots"]').attr('content'),'noindex, follow');
 if(launch){
  const $home=load(html('')),$areas=load(html('areas-of-law'));
  for(const slug of deferred){
   assert.equal($home('.desk-link[href="/'+slug+'/"],.knowledge-link[href="/'+slug+'/"]').length,0);
   assert.equal($areas('#planned-coverage [data-planned-sections] a[href="/'+slug+'/"]').length,1);
   const $empty=load(html(slug));assert.equal($empty('[data-pagefind-body]').length,0,'Empty section included in Pagefind: '+slug);
   assert.equal($empty('meta[name="robots"]').attr('content'),'noindex, follow');
  }
  for(const slug of active)assert.equal($home('.knowledge-link[href="/'+slug+'/"]').length,1);
  for(const route of activeHubs){assert.equal($home('.subject-section a[href="'+route+'"]').length,1);assert.equal($areas('#current-coverage a[href="'+route+'"]').length,1);assert.equal(load(routeMarkup(route))('[data-pagefind-body]').length,1)}
  for(const route of plannedHubs){
   assert.equal($home('.subject-section a[href="'+route+'"]').length,0);
   assert.equal($areas('#planned-coverage [data-planned-hubs] a[href="'+route+'"]').length,1);
   const $empty=load(routeMarkup(route));assert.equal($empty('[data-pagefind-body]').length,0,'Empty hub included in Pagefind: '+route);
   assert.equal($empty('meta[name="robots"]').attr('content'),'noindex, follow');
  }
  assert.equal($areas('#planned-coverage').attr('data-pagefind-ignore'),'all');
  assert.equal(load(html('news'))('main a[href="/news/digests/"]').length,digestActive?1:0);
  const sitemap=readFileSync('dist/sitemap.xml','utf8');
  for(const route of [...deferred.map(s=>'/'+s+'/'),...plannedHubs])assert.ok(!sitemap.includes('https://example.invalid'+route+'</loc>'),'Empty route in sitemap: '+route);
  console.log('Coverage presentation passed: '+active.length+' active sections, '+deferred.length+' deferred sections, '+activeHubs.length+' populated hubs, '+plannedHubs.length+' planned hubs.');
 }
 console.log('Navigation markup passed: '+(launch?'indexing-enabled':'preview')+', account links '+(accountLinks?'opt-in':'off')+'; direct journal route retained.');
 return {active,deferred,activeHubs,plannedHubs,digestActive};
}
// Give related-card fixtures a stronger shared subject match than the
// single-subject distractors, including real publications in the collection.
const relatedFixtureAreas=['msme-law','civil-procedure'];
const basic=(type,slug,title,subjects=['msme-law'],publicationDate='2020-01-02')=>`---
title: ${title}
description: Synthetic test content only
slug: ${slug}
type: ${type}
areas: ${JSON.stringify(subjects)}
jurisdiction: TEST ONLY
author: Synthetic test author
reviewer: Synthetic test reviewer
publishedAt: ${publicationDate}
reviewedAt: ${publicationDate}
sources:
  - title: Synthetic test reference
    url: https://example.invalid/fixture
    kind: primary
    pinpoint: Test paragraph 1
draft: false
`;
const mediaDir='public/media',fixtureMedia=[];
try{
 // Exercise the real collection before synthetic content can populate empty sections.
 expectBuild(true,true,true);
 baselineRoutes=htmlRoutes();
 baselineCoverage=assertNavigation(true,true,['','journal','education']);
 assertSection16(true);
 assertCitations(true);
 if(process.env.RR_TEST_BROWSER==='1')await testSearch({launch:true,navigationOnly:true,accountHref:accountFixture+'/',coverage:baselineCoverage,realArticle:{route:section16Route,title:section16.title,featured:section16.featuredImage.featured,thumbnail:section16.featuredImage.thumbnail,alt:section16.featuredImage.alt,links:section16Links}});
 const original=await sharp({create:{width:960,height:540,channels:3,background:'#345678'}}).png().toBuffer();
 const {outputs}=await createDerivatives(original,{id:'12345678-1234-4234-8234-123456789abc',sha256:digest(original),bytes:original.length,...inspectImage(original)});
 if(!existsSync(mediaDir))mkdirSync(mediaDir);
 for(const o of outputs){const path=join(mediaDir,o.descriptor.file);assert.ok(!existsSync(path),'Refusing to overwrite existing media');writeFileSync(path,o.data,{flag:'wx'});fixtureMedia.push(path)}
 const ref=o=>({src:'/media/'+o.descriptor.file,sha256:o.descriptor.sha256,width:o.descriptor.width,height:o.descriptor.height});
 const inlineImage={image:ref(outputs[0]),alt:'Synthetic inline image',caption:'Inline caption <b>literal</b>',credit:'Inline fixture credit'};
 const featuredImage=stringify({featuredImage:{featured:ref(outputs[0]),thumbnail:ref(outputs[1]),alt:'Synthetic featured image',caption:'Fixture caption',credit:'Fixture credit'},inlineImages:[inlineImage,{...inlineImage,caption:''}]});
 writeFileSync(statuteFixture,JSON.stringify(statute));
 writeFileSync(join(fixture,'article.md'),basic('research','rr-test-article','RR TEST ARTICLE',relatedFixtureAreas,'2020-01-02T13:15:00+05:30').replace('author: Synthetic test author','author: Rule & Ratio\nauthorType: Organization')+featuredImage+`seo:
  title: Search fixture headline
  description: Search fixture description
  focusKeyword: private-focus-token
  socialTitle: Social fixture headline
  socialDescription: Social fixture description
statuteRefs:
  - act: rr-test-act
    provision: section-1
---
## Synthetic section

Fixture only, not legal information.

[[rr-public-inline:1]]

### Nested heading

Test article body.

[[rr-public-inline:2]]
`);
 writeFileSync(join(fixture,'judgment.md'),basic('judgment','rr-test-case','RR TEST CASE',relatedFixtureAreas)+`judgment:
  caseName: Synthetic case, not a real judgment
  court: Synthetic court
  decisionDate: 2020-01-01
  caseNumber: TEST-ONLY
  citation: RR TEST CITATION
  equivalentCitations: [RR TEST PARALLEL]
  bench: [Synthetic Judge A, Synthetic Judge B]
  benchStrength: 2
  decisionKind: judgment
  judgmentUrl: https://example.invalid/fixture
---
## Test reasoning

Synthetic body; never publish.
`);
 const treating=basic('judgment','rr-test-later-case','RR TEST LATER CASE')+`judgment:
  caseName: Synthetic later case
  court: Synthetic court
  decisionDate: 2020-01-02
  caseNumber: TEST-LATER
  decisionKind: reference-order
  judgmentUrl: https://example.invalid/fixture
  treatments:
    - relation: distinguished
      targetCase: Synthetic case, not a real judgment
      targetSlug: rr-test-case
      issue: Synthetic issue only
      pinpoint: Paragraph 99
      explanation: Synthetic treatment, not law.
---
## Synthetic later reasoning
Test only.
`;
 writeFileSync(join(fixture,'later-case.md'),treating);
 writeFileSync(join(fixture,'hidden.md'),`---
title: RR TEST HIDDEN DRAFT
description: Synthetic draft
slug: rr-test-hidden
type: research
areas: [msme-law]
jurisdiction: TEST ONLY
author: Synthetic test author
draft: true
---
Not a public article. rrhiddenquartzxylophone
`);
 const newsFixture=basic('news','rr-test-news','RR TEST NEWS')+`news:
  kind: interim-order
  eventDate: 2020-01-01
  authority: Synthetic court
  identifier: TEST NEWS ORDER
  primaryUrl: https://example.invalid/fixture
  verification: verified
---
## Synthetic interim order
Test only. No real legal development.
`;
 writeFileSync(join(fixture,'news.md'),newsFixture);
 const digestFixture=basic('news','rr-test-digest','RR TEST DIGEST')+`news:
  kind: digest
  eventDate: 2020-01-01
  authority: Synthetic editorial desk
  identifier: TEST DIGEST
  primaryUrl: https://example.invalid/fixture
  verification: verified
  digest:
    frequency: daily
    start: 2020-01-01
    end: 2020-01-01
    reportSlugs: [rr-test-news]
---
Synthetic digest, not legal information.
`;
 writeFileSync(join(fixture,'digest.md'),digestFixture);
 // A newer, single-subject publication exercises competition for the four
 // related-reading slots even when the repository has no genuine articles.
 const noteFixture=parse(basic('research','rr-test-noindex','RR TEST NOINDEX',['msme-law'],'2021-01-02').slice(4));
 noteFixture.citationStyle='scholarly-v1';noteFixture.citationBibliography=true;
 noteFixture.sources=[{title:'Synthetic statute',url:'https://example.invalid/act',kind:'primary',pinpoint:'Sections 1–2',authorityId:'act',authorityType:'legislation',citationData:{year:2020,jurisdiction:'India'}},{title:'Synthetic case v. Test',url:'https://example.invalid/case',kind:'secondary',pinpoint:'Para 3',authorityId:'case',authorityType:'judgment',citationData:{citation:'TEST 2020 1'}}];
 noteFixture.notes=[{id:'second',uses:[{authorityId:'case',locator:{type:'paragraph',value:'5'}}]},{id:'first',uses:[{authorityId:'act',locator:{type:'section',value:'1'}},{authorityId:'case',locator:{type:'paragraph',value:'3'}}]}];
 writeFileSync(join(fixture,'noindex.md'),'---\n'+stringify({...noteFixture,inlineImages:[inlineImage]})+`seo:
  noindex: true
---
Synthetic noindex fixture, not confidential. [^first]

Later proposition. [^second]

[[rr-public-inline:1]]
`);
 expectBuild(true,false,true);
 const previewRoutes=htmlRoutes();
 assertNavigation(false,true,['','research/rr-test-article','research/rr-test-noindex','journal']);
 for(const o of outputs)assert.deepEqual(readFileSync(join('dist/media',o.descriptor.file)),o.data);
 assert.match(html('news/digests'),/RR TEST DIGEST/);
 assert.match(html('news/rr-test-digest'),/Developments in this edition/);
 assert.ok(html('news/rr-test-digest').includes('/news/rr-test-news/'));
 assert.match(html('news'),/RR TEST NEWS/);
 assert.match(html('news/rr-test-news'),/Interim order/);
 assert.match(html('news/rr-test-news'),/TEST NEWS ORDER/);
 const article=html('research/rr-test-article');
 const judgment=html('judgments/rr-test-case');
 const home=html('');
 const hub=html('areas-of-law/msme-law');
 const act=html('bare-acts/acts/rr-test-act');
 const provision=html('bare-acts/acts/rr-test-act/provisions/section-1');
 const amendment=html('bare-acts/acts/rr-test-act/amendments/revision');
 const $media=load(article),hero=$media('.article-shell > .article-featured-image'),heroImg=hero.find('img');
 const mastheadSymbol=$media('.masthead-lockup img.masthead-symbol');
 assert.equal(mastheadSymbol.length,1);
 assert.equal(mastheadSymbol.attr('alt'),'Rule & Ratio monogram');
 assert.equal(mastheadSymbol.attr('aria-hidden'),'true');
 assert.equal(mastheadSymbol.closest('a').attr('aria-label'),'Rule and Ratio home');
 assert.equal($media('img:not([alt])').length,0,'Every article image requires an alt attribute');
 const featured=outputs[0].descriptor,thumbnail=outputs[1].descriptor;
 assert.equal(hero.length,1);
 assert.equal(heroImg.attr('src'),'/media/'+featured.file);
 assert.equal(heroImg.attr('alt'),'Synthetic featured image');
 assert.equal(heroImg.attr('width'),String(featured.width));assert.equal(heroImg.attr('height'),String(featured.height));
 assert.equal(heroImg.attr('loading'),'eager');assert.equal(heroImg.attr('fetchpriority'),'high');
 assert.equal(hero.find('.publication-image-caption').text(),'Fixture caption');
 assert.equal(hero.find('.publication-image-credit').text(),'Image: Fixture credit');
 const inlineFigures=$media('.article-body > figure.article-inline-image');
 assert.equal(inlineFigures.length,2);
 for(const f of inlineFigures.toArray()){
  const image=$media(f).find('img');
  assert.equal(image.attr('src'),'/media/'+featured.file);assert.equal(image.attr('alt'),'Synthetic inline image');
  assert.equal(image.attr('width'),String(featured.width));assert.equal(image.attr('height'),String(featured.height));
  assert.equal(image.attr('loading'),'lazy');assert.equal(image.attr('decoding'),'async');assert.equal(image.attr('fetchpriority'),undefined);
  assert.equal($media(f).find('.publication-image-credit').text(),'Image: Inline fixture credit');
 }
 assert.equal(inlineFigures.eq(0).find('.publication-image-caption').text(),'Inline caption <b>literal</b>');
 assert.equal(inlineFigures.eq(0).find('b').length,0);
 assert.equal(inlineFigures.eq(1).find('.publication-image-caption').length,0);
 assert.equal(inlineFigures.eq(0).prev().text(),'Fixture only, not legal information.');
 assert.equal(inlineFigures.eq(0).next().text(),'Nested heading');
 assert.doesNotMatch($media('.article-body').html(),/rr-public-inline:/);
 const $inlineOnly=load(html('research/rr-test-noindex'));
 assert.deepEqual($inlineOnly('.rr-note-marker a').toArray().map(e=>$inlineOnly(e).text()),['1','2']);
 assert.equal($inlineOnly('#sources .rr-citation-note').length,2);
 assert.match($inlineOnly('#sources .rr-citation-note').eq(1).text(),/\(n 1\), para 5/);
 assert.equal($inlineOnly('.article-featured-image').length,0);
 assert.equal($inlineOnly('.article-body > figure.article-inline-image').length,1);
 const checkCard=(markup,location)=>{
  const $=load(markup),card=$('.publication-card').filter((_,el)=>$(el).find('h3 a[href="/research/rr-test-article/"]').length>0);
  assert.equal(card.length,1,'Expected featured fixture card in '+location);
  const image=card.find('.publication-thumbnail img');
  assert.equal(image.attr('src'),'/media/'+thumbnail.file);assert.equal(image.attr('alt'),'Synthetic featured image');
  assert.equal(image.attr('width'),String(thumbnail.width));assert.equal(image.attr('height'),String(thumbnail.height));
  assert.equal(image.attr('loading'),'lazy');assert.equal(image.attr('fetchpriority'),undefined);
  assert.equal(card.find('.publication-image-credit').text(),'Image: Fixture credit');
  assert.equal(card.find('.publication-image-caption').length,0);
 };
 checkCard(html('research'),'research listing');checkCard(hub,'MSME law hub');checkCard(judgment,'related reading');
 if(home.includes('RR TEST ARTICLE'))checkCard(home,'homepage');
 assert.equal(load(judgment)('.article-featured-image').length,0);
 const $listing=load(html('research'));
 assert.equal($listing('.publication-card').filter((_,el)=>$listing(el).find('h3 a[href="/research/rr-test-noindex/"]').length>0).find('.publication-image').length,0);
 assert.match(hub,/RR TEST ARTICLE/);
 assert.match(hub,/RR TEST CASE/);
 assert.match(hub,/RR TEST STATUTE/);
 assert.match(html('bare-acts'),/RR TEST STATUTE/);
 assert.ok(act.includes('/bare-acts/acts/rr-test-act/provisions/section-1/'));
 assert.ok(act.includes('/bare-acts/acts/rr-test-act/amendments/revision/'));
 assert.match(act,/data-statute-directory/);
 assert.match(act,/RR TEST STATE RULE/);
 assert.match(provision,/data-version-reader/);
 assert.match(provision,/RR TEST STATE RULE/);
 assert.match(provision,/RR TEST ORIGINAL TEXT/);
 assert.match(provision,/RR TEST REVISED TEXT/);
 assert.match(provision,/RR TEST ORIGINAL COMMENTARY/);
 assert.ok(provision.includes('/research/rr-test-article/'));
 assert.ok(provision.includes('/bare-acts/acts/rr-test-act/amendments/revision/'));
 assert.ok(amendment.includes('/bare-acts/acts/rr-test-act/provisions/section-1/'));
 assert.ok(article.includes('/bare-acts/acts/rr-test-act/provisions/section-1/'));
 assert.ok(article.includes('/areas-of-law/msme-law/'));
 assert.ok(!existsSync('dist/bare-acts/acts/example-draft/index.html'));
 assert.ok(!existsSync('dist/bare-acts/acts/msmed-act-2006/index.html'));
 assert.match(article,/Synthetic test reviewer/);
 assert.match(article,/Synthetic test reference/);
 assert.match(article,/href="#synthetic-section"/);
 assert.match(article,/href="\/judgments\/rr-test-case\/"/);
 assert.match(judgment,/Synthetic court/);
 assert.match(judgment,/TEST-ONLY/);
 assert.match(judgment,/RR TEST PARALLEL/);
 assert.match(judgment,/2 judges/);
 assert.match(judgment,/Subsequent judicial treatment/);
 assert.match(judgment,/Distinguished/);
 assert.match(judgment,/Paragraph 99/);
 assert.ok(judgment.includes('/judgments/rr-test-later-case/'));
 const later=html('judgments/rr-test-later-case');
 assert.match(later,/Reference order/);
 assert.match(later,/Authorities considered/);
 assert.ok(later.includes('/judgments/rr-test-case/'));
 assert.match(html('judgments'),/judgment-filters/);
 assert.match(html('judgments'),/rr test parallel/);
 assert.match(judgment,/Read the judgment text/);
 assert.match(judgment,/href="\/research\/rr-test-article\/"/);
 assert.match(html('research'),/RR TEST ARTICLE/);
 assert.match(html('judgments'),/RR TEST CASE/);
 // Homepage shows at most six latest entries; fixture dates are intentionally historical.
 if(home.includes('RR TEST ARTICLE'))assert.match(home,/href="\/research\/rr-test-article\/"/);
 for(const page of [article,judgment,home,html('research')])assert.doesNotMatch(page,/RR TEST HIDDEN DRAFT/);
 assert.ok(!existsSync('dist/research/rr-test-hidden/index.html'));
 assert.ok(existsSync('dist/pagefind/pagefind.js'));
 assert.match(article,/noindex, follow/);
 const $preview=load(article);
 assert.equal($preview('meta[property="og:image"]').length,0);
 assert.equal($preview('meta[name="twitter:image"]').length,0);
 assert.equal($preview('meta[name="twitter:card"]').attr('content'),'summary');
 assert.ok(!existsSync('dist/sitemap.xml'));
 assert.ok(!existsSync('dist/rss.xml'));
 assert.equal(readFileSync('dist/robots.txt','utf8'),'User-agent: *\nAllow: /\n');
 if(process.env.RR_TEST_BROWSER==='1')await testSearch({accountHref:accountFixture+'/'});
 expectBuild(true,true,true);
 const fixtureCoverage=assertNavigation(true,true,['','research/rr-test-article','research/rr-test-noindex','journal']);
 assert.deepEqual(htmlRoutes(),previewRoutes,'Production and preview route inventories differ');
 assert.deepEqual([...fixtureCoverage.active].sort(),[...new Set([...baselineCoverage.active,'news','judgments','bare-acts','research','areas-of-law'])].sort(),'Published fixtures did not activate the expected sections');
 assert.deepEqual([...fixtureCoverage.activeHubs].sort(),[...new Set([...baselineCoverage.activeHubs,'/areas-of-law/msme-law/','/areas-of-law/civil-procedure/'])].sort(),'Published fixtures did not activate the expected hubs');
 assert.ok(fixtureCoverage.digestActive,'Reviewed digest must restore its directory link');
 if(process.env.RR_TEST_BROWSER==='1')await testSearch({launch:true,navigationOnly:true,accountHref:accountFixture+'/',coverage:fixtureCoverage});
 const sitemap=readFileSync('dist/sitemap.xml','utf8');
 const rss=readFileSync('dist/rss.xml','utf8');
 const catalogue=JSON.parse(readFileSync('dist/rr-seo-catalogue.json','utf8'));
 assert.equal(catalogue.schema,'rr.seo-catalogue.v1');
 assert.deepEqual(catalogue.articles.find(e=>e.path==='/research/rr-test-article/'),{path:'/research/rr-test-article/',title:'RR TEST ARTICLE',areas:relatedFixtureAreas});
 assert.ok(!catalogue.articles.some(e=>/rr-test-hidden|rr-test-noindex/.test(e.path)));
 assert.doesNotMatch(JSON.stringify(catalogue),/private-focus-token/);
 const prodArticle=html('research/rr-test-article');
 const $article=load(prodArticle),$noindex=load(html('research/rr-test-noindex'));
 assert.equal($article('title').text(),'Search fixture headline | Rule & Ratio');
 assert.equal($article('h1').first().text(),'RR TEST ARTICLE');
 assert.equal($article('meta[name="description"]').attr('content'),'Search fixture description');
 assert.equal($article('meta[property="og:title"]').attr('content'),'Social fixture headline');
 assert.equal($article('meta[name="twitter:description"]').attr('content'),'Social fixture description');
 const url='https://example.invalid/media/'+featured.file;
 assert.equal($article('meta[property="og:image"]').attr('content'),url);
 assert.equal($article('meta[property="og:image:secure_url"]').attr('content'),url);
 assert.equal($article('meta[property="og:image:type"]').attr('content'),'image/webp');
 assert.equal($article('meta[property="og:image:width"]').attr('content'),String(featured.width));
 assert.equal($article('meta[property="og:image:height"]').attr('content'),String(featured.height));
 assert.equal($article('meta[property="og:image:alt"]').attr('content'),'Synthetic featured image');
 assert.equal($article('meta[name="twitter:image"]').attr('content'),url);
 assert.equal($article('meta[name="twitter:image:alt"]').attr('content'),'Synthetic featured image');
 assert.equal($article('meta[name="twitter:card"]').attr('content'),'summary_large_image');
 const schemas=$=>$('script[type="application/ld+json"]').toArray().map(s=>JSON.parse($(s).text()));
 const articleSchema=schemas($article).find(s=>s['@type']==='Article');
 assert.deepEqual(articleSchema.author,{'@type':'Organization',name:'Rule & Ratio',url:'https://example.invalid/about/'});
 assert.equal(articleSchema.datePublished,'2020-01-02T07:45:00.000Z');
 assert.equal($article('meta[property="article:published_time"]').attr('content'),articleSchema.datePublished);
 const judgmentSchema=schemas(load(html('judgments/rr-test-case'))).find(s=>s['@type']==='Article');
 assert.deepEqual(judgmentSchema.author,{'@type':'Person',name:'Synthetic test author'});
 assert.equal(judgmentSchema.datePublished,'2020-01-02');
 assert.deepEqual(articleSchema.image,{'@type':'ImageObject',url,contentUrl:url,width:featured.width,height:featured.height,caption:'Fixture caption',creditText:'Fixture credit'});
 for(const page of ['','judgments/rr-test-case','research/rr-test-noindex']){
  const $=load(html(page));
  assert.equal($('meta[property="og:image"]').attr('content'),'https://example.invalid/brand/social-card-v1.png');
  assert.equal($('meta[property="og:image:type"]').attr('content'),'image/png');
  assert.equal($('meta[property="og:image:width"]').attr('content'),'1200');
  assert.equal($('meta[property="og:image:height"]').attr('content'),'630');
  assert.equal($('meta[name="twitter:card"]').attr('content'),'summary_large_image');
  for(const schema of schemas($))if(['Article','NewsArticle'].includes(schema['@type']))assert.equal(schema.image,undefined);
 }
 assert.equal(schemas($noindex).length,0);
 const social=await sharp(readFileSync('dist/brand/social-card-v1.png')).metadata();
 assert.equal(social.width,1200);assert.equal(social.height,630);assert.equal(social.format,'png');
 assert.equal($article('link[rel="canonical"]').attr('href'),'https://example.invalid/research/rr-test-article/');
 assert.equal($article('meta[name="keywords"]').length,0);
 assert.doesNotMatch(prodArticle,/private-focus-token/);
 assert.equal($noindex('meta[name="robots"]').attr('content'),'noindex, follow');
 assert.ok(!sitemap.includes('/research/rr-test-noindex/'));
 assert.ok(!rss.includes('/research/rr-test-noindex/'));
 assert.ok(sitemap.includes('https://example.invalid/research/rr-test-article/'));
 assert.ok(sitemap.includes('https://example.invalid/bare-acts/acts/rr-test-act/provisions/section-1/'));
 assert.ok(sitemap.includes('https://example.invalid/areas-of-law/msme-law/'));
 assert.ok(!sitemap.includes('/areas-of-law/legal-ethics/'));
 assert.ok(!sitemap.includes('/search/'));
 assert.ok(!sitemap.includes('rr-test-hidden'));
 assert.ok(!sitemap.includes('/bare-acts/acts/msmed-act-2006/'));
 assert.ok(rss.includes('https://example.invalid/research/rr-test-article/'));
 assert.ok(!rss.includes('rr-test-hidden'));
 assert.ok(!rss.includes('/bare-acts/acts/rr-test-act/'));
 assert.match(prodArticle,/https:\/\/example\.invalid\/research\/rr-test-article\//);
 assert.match(prodArticle,/application\/ld\+json/);
 assert.match(html('search'),/noindex, follow/);
 assert.match(html('areas-of-law/legal-ethics'),/noindex, follow/);
 assert.equal(readFileSync('dist/robots.txt','utf8'),'User-agent: *\nAllow: /\nSitemap: https://example.invalid/sitemap.xml\n');
 assert.ok(rss.includes('/news/rr-test-news/'));
 writeFileSync(join(fixture,'news.md'),newsFixture.replace('verification: verified','verification: pending'));
 expectBuild(false);
 writeFileSync(join(fixture,'news.md'),newsFixture);
 writeFileSync(join(fixture,'digest.md'),digestFixture.replace('reportSlugs: [rr-test-news]','reportSlugs: [missing-news]'));
 expectBuild(false);
 writeFileSync(join(fixture,'digest.md'),digestFixture);
 assert.ok(rss.includes('/news/rr-test-digest/'));
 // An unresolved reference must fail even if the article metadata is otherwise valid.
 writeFileSync(join(fixture,'broken-ref.md'),basic('research','rr-broken-ref','Broken reference fixture')+`statuteRefs:
  - act: rr-test-act
    provision: missing
---
Test only.
`);
 expectBuild(false);
 rmSync(join(fixture,'broken-ref.md'));
 // Internal judicial references cannot resolve to an unpublished or nonexistent case.
 writeFileSync(join(fixture,'later-case.md'),treating.replace('targetSlug: rr-test-case','targetSlug: missing-judgment'));
 expectBuild(false);
 writeFileSync(join(fixture,'later-case.md'),treating);
 // Overlapping effective intervals must fail.
 const invalidStatute=structuredClone(statute);
 invalidStatute.provisions[0].versions[0].effectiveUntil='2020-01-01';
 writeFileSync(statuteFixture,JSON.stringify(invalidStatute));
 expectBuild(false);
 writeFileSync(statuteFixture,JSON.stringify(statute));
 writeFileSync(join(fixture,'invalid.md'),`---
title: Invalid fixture
description: Missing required publication metadata
type: research
areas: [general]
jurisdiction: TEST ONLY
author: Synthetic test author
draft: false
---
Invalid publication.
`);
 expectBuild(false);
 console.log('Publication tests passed (routing, review metadata, citations, contents, related links, draft exclusion and invalid-entry rejection).');
}finally{
 for(const file of fixtureMedia)rmSync(file,{force:true});
 if(existsSync(mediaDir)&&readdirSync(mediaDir).length===0)rmSync(mediaDir,{recursive:true});
 rmSync(fixture,{recursive:true,force:true});
 rmSync(statuteFixture,{force:true});
 // Always discard synthetic output and restore a clean production build.
 rmSync('dist',{recursive:true,force:true});
 expectBuild(true);
 assertNavigation(false,false,['','journal']);
 assertSection16(false);
 assertCitations(false);
 if(baselineRoutes)assert.deepEqual(htmlRoutes(),baselineRoutes,'Clean preview and production route inventories differ');
 assert.doesNotMatch(readFileSync('dist/rr-seo-catalogue.json','utf8'),/rr-test-/);
 assert.ok(!existsSync('dist/news/rr-test-news/index.html'));
 assert.ok(!existsSync('dist/news/rr-test-digest/index.html'));
 assert.doesNotMatch(html('news/digests'),/RR TEST DIGEST/);
 assert.ok(!existsSync('dist/research/rr-test-article/index.html'));
 for(const file of fixtureMedia)assert.ok(!existsSync(join('dist/media',file.split(/[\\/]/).pop())),'Synthetic media remains in clean build');
 assert.ok(!existsSync('dist/judgments/rr-test-case/index.html'));
 assert.ok(!existsSync('dist/judgments/rr-test-later-case/index.html'));
 assert.doesNotMatch(html(''),/RR TEST (ARTICLE|CASE|HIDDEN DRAFT)/);
 assert.ok(!existsSync('dist/bare-acts/acts/rr-test-act/index.html'));
 assert.ok(!existsSync('dist/sitemap.xml'));
 assert.ok(!existsSync('dist/rss.xml'));
 assert.doesNotMatch(html('areas-of-law/msme-law'),/RR TEST (ARTICLE|CASE|STATUTE)/);
}

// The original executable page is built only in a disposable, separate test workspace.
if(process.env.RR_TEST_BROWSER==='1')await testIsolatedMsmeFixture();
