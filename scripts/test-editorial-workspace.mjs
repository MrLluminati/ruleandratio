import {validateInlinePreparation,parseInlinePreparation} from './inline-media-preparation.mjs';
import {validateMediaPreparation} from './media-release-preparation.mjs';
import {releaseRowQuery,parseManifest} from './public-release-bridge.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {editorialRoute,inspectDraft} from '../studio/editorial-workspace.mjs';
import {projectPublication} from '../studio/publication-status.mjs';
const site='https://admin.example.invalid';
const raw='---\ntitle: Synthetic note\ndescription: Test only\nslug: test-note\ntype: education\nareas: [msme-law]\nauthor: Synthetic author\njurisdiction: TEST ONLY\ndraft: true\nsources:\n  - title: Synthetic source\n    url: https://example.invalid/law\n    kind: primary\n    pinpoint: Section 1\n---\n## Test\n\n<script>alert(1)</script>\n';
test('draft source guard',async()=>{
 const d=await inspectDraft('article',raw);assert.equal(d.sources.length,1);
 await assert.rejects(()=>inspectDraft('article',raw.replace('draft: true','draft: false')));
 await assert.rejects(()=>inspectDraft('article',raw.replace('https://example.invalid/law','javascript:alert(1)')));
});
test('private workflow: assignments, immutable revisions, stale writes, review, reopening and audit',async()=>{
 const sql=new DatabaseSync(':memory:');
 for(const file of ['0001_identity_and_editorial.sql','0002_authentication.sql','0003_editorial_workspace.sql','0004_editorial_generation.sql','0007_current_review.sql','0014_publication_release_contract.sql','0015_staff_profile_details.sql','0015_public_deployment_receipts.sql','0021_inline_deployment_receipts.sql','0023_featured_deployment_receipts.sql'])sql.exec(readFileSync(new URL('../studio/migrations/'+file,import.meta.url),'utf8'));
 const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 const actors={};for(const role of ['owner','admin','author','reviewer']){actors[role]={id:role,role,status:'active',kind:'staff'};sql.prepare("INSERT INTO staff_accounts(id,issuer,subject,role,status,created_at) VALUES (?,?,?,?,?,?)").run(role,'issuer',role,role,'active',1)}
 const call=(p,actor,body,origin=site)=>editorialRoute(new Request(site+p,body?{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)}:{}),DB,actor,1700000000);
 const doc=()=>sql.prepare('SELECT * FROM editorial_documents').get();
 const version=()=>({hash:doc().current_revision_hash,plan:doc().review_plan_hash,status:doc().status,generation:String(doc().generation)});
 try{
  assert.equal((await call('/studio',{kind:'member',id:'m',status:'active'})).status,403);
  const accountOwner=await call('/studio/accounts',{...actors.owner,accessEmail:'self@example.invalid'});
  assert.equal(accountOwner.status,200);assert.match(accountOwner.headers.get('cache-control'),/no-store/);
  const ownerAccountHtml=await accountOwner.text();
  assert.match(ownerAccountHtml,/My staff account/);assert.match(ownerAccountHtml,/Account information/);assert.match(ownerAccountHtml,/<details class="account-disclosure"><summary>Role and permissions/);assert.match(ownerAccountHtml,/<details class="account-disclosure"><summary>Technical account details/);assert.match(ownerAccountHtml,/Editorial activity/);assert.match(ownerAccountHtml,/self@example\.invalid/);
  const staff=await call('/studio/accounts?view=staff',actors.owner);assert.equal(staff.status,200);
  const staffHtml=await staff.text();assert.match(staffHtml,/4 staff accounts/);assert.doesNotMatch(staffHtml,/self@example\.invalid/);
  assert.match(await (await call('/studio/accounts?view=staff&role=reviewer&status=active',actors.owner)).text(),/1 staff accounts/);
  assert.match(ownerAccountHtml,/href="\/studio\/accounts" aria-current="page"/);
  for(const role of ['admin','author','reviewer']){
   const ownAccount=await call('/studio/accounts',actors[role]);assert.equal(ownAccount.status,200);
   const html=await ownAccount.text();assert.match(html,/My staff account/);assert.doesNotMatch(html,/Owner-only directory|class="account-directory"|self@example\.invalid/);
   assert.equal((await call('/studio/accounts?view=staff',actors[role])).status,403);
  }
  assert.equal((await call('/studio/accounts',{kind:'member',id:'m',status:'active'})).status,403);
  assert.equal((await call('/studio/accounts',{...actors.owner,id:'unknown'})).status,403);
  assert.equal((await call('/studio/accounts',actors.owner,{role:'admin'})).status,400);
  const profile={action:'save-profile',fullName:'Test Owner',designation:'Editor-in-Chief',biography:'Research <script>test</script>'};
  assert.equal((await call('/studio/accounts',actors.owner,profile,'https://other.invalid')).status,403);
  assert.equal((await call('/studio/accounts',actors.owner,{...profile,role:'author'})).status,400);
  assert.equal((await call('/studio/accounts',actors.owner,{...profile,staffId:'author'})).status,400);
  assert.equal((await call('/studio/accounts',actors.owner,{...profile,fullName:''})).status,400);
  const savedProfile=await call('/studio/accounts',actors.owner,profile);assert.equal(savedProfile.status,303);
  assert.equal(savedProfile.headers.get('location'),'/studio/accounts?saved=1');
  assert.equal(sql.prepare('SELECT designation FROM staff_profile_details WHERE staff_id=?').get('owner').designation,'Editor-in-Chief');
  assert.equal(sql.prepare('SELECT role FROM staff_accounts WHERE id=?').get('owner').role,'owner');
  const updatedProfile=await (await call('/studio/accounts',actors.owner)).text();
  assert.match(updatedProfile,/Test Owner/);assert.match(updatedProfile,/Editor-in-Chief/);assert.doesNotMatch(updatedProfile,/<dt>Full name<\/dt>|<dt>Designation<\/dt>/);assert.ok(updatedProfile.includes('&lt;script&gt;test&lt;/script&gt;'));
  assert.match(await (await call('/studio/accounts?view=staff',actors.owner)).text(),/Editor-in-Chief/);
  assert.doesNotMatch(await (await call('/studio/accounts',actors.author)).text(),/Test Owner/);
  assert.equal((await call('/studio/accounts',actors.author,{...profile,fullName:'Test Author',designation:'Research associate'})).status,303);
  assert.equal(sql.prepare('SELECT full_name FROM staff_profile_details WHERE staff_id=?').get('author').full_name,'Test Author');
  // Optional professional fields may be omitted without affecting account access.
  assert.equal((await call('/studio/accounts',actors.reviewer,{action:'save-profile',fullName:'Test Reviewer'})).status,303);
  const minimal=sql.prepare('SELECT full_name,designation,biography FROM staff_profile_details WHERE staff_id=?').get('reviewer');
  assert.equal(minimal.full_name,'Test Reviewer');assert.equal(minimal.designation,'');assert.equal(minimal.biography,'');
  const minimalHtml=await (await call('/studio/accounts',actors.reviewer)).text();
  assert.match(minimalHtml,/Test Reviewer/);assert.equal((minimalHtml.match(/href="\/cdn-cgi\/access\/logout"/g)??[]).length,1);
  assert.equal(sql.prepare('SELECT role FROM staff_accounts WHERE id=?').get('reviewer').role,'reviewer');
  assert.equal((await call('/studio/accounts?view=staff&page=0',actors.owner)).status,400);
  assert.equal((await call('/studio/create',actors.author,{kind:'article',raw})).status,403);
  assert.equal((await call('/studio/create',actors.owner,{kind:'article',raw},'https://other.invalid')).status,403);
  const made=await call('/studio/create',actors.owner,{kind:'article',raw,issues:'Verify savings'});assert.equal(made.status,303);
  const p=made.headers.get('location');assert.equal((await call(p,actors.author)).status,404);
  assert.equal((await call(p+'/assign',actors.owner,{...version(),staffId:'author',operation:'grant'})).status,303);
  assert.equal((await call(p+'/assign',actors.owner,{...version(),staffId:'reviewer',operation:'grant'})).status,303);
  const preview=await (await call(p,actors.author)).text();assert.match(preview,/Publication sections/);assert.doesNotMatch(preview,/name="raw"|Record review|Prepare public candidate/);
  assert.equal((await call(p+'?view=review',actors.author)).status,404);
  assert.equal((await call(p+'?view=release',actors.reviewer)).status,404);
  assert.equal((await call(p+'?view=settings',actors.author)).status,404);
  assert.match(await (await call(p+'?view=edit',actors.author)).text(),/Save new revision/);
  assert.match(await (await call('/studio',actors.owner)).text(),/Recent publications/);
  assert.match(await (await call('/studio/documents?q=Synthetic&kind=article&status=draft',actors.author)).text(),/1 matching publication/);
  assert.match(await (await call('/studio/documents?q=NoSuchTitle',actors.owner)).text(),/0 matching publications/);
  assert.equal((await call('/studio/documents?status=unknown',actors.owner)).status,400);
  assert.equal((await call('/studio/create',actors.author)).status,403);
  assert.equal((await call('/studio/create',actors.owner)).status,200);assert.ok(preview.includes('&lt;script&gt;'));assert.ok(!preview.includes('<script>'));
  assert.equal((await call(p+'/edit',actors.reviewer,{...version(),raw:raw+'Change'})).status,403);
  const stale=version();assert.equal((await call(p+'/edit',actors.author,{...stale,raw:raw+'Change'})).status,303);
  assert.equal((await call(p+'/edit',actors.author,{...stale,raw:raw+'Other'})).status,409);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM editorial_revisions').get().n,2);
  assert.equal((await call(p+'/submit',actors.author,version())).status,303);
  const reviewHtml=await (await call(p+'?view=review',actors.reviewer)).text();assert.match(reviewHtml,/type="radio" name="releaseScope" value="restricted" checked/);assert.match(reviewHtml,/type="radio" name="releaseScope" value="public-release"/);assert.match(reviewHtml,/type="radio" name="releaseScope" value="premium-release"/);assert.doesNotMatch(reviewHtml,/name="(?:publicReleaseApproved|premiumReleaseApproved)"/);
  assert.doesNotMatch(await (await call(p+'?view=review',actors.reviewer)).text(),/Prepare private premium manifest/);
  const basic={...version(),reviewerName:'Synthetic reviewer',summary:'Verified for test',confirm:'yes',decision:'approved'};
  assert.equal((await call(p+'/review',actors.author,basic)).status,403);
  assert.equal((await call(p+'/review',actors.reviewer,basic)).status,422);
  const plan=JSON.parse(doc().review_plan_json),draft=await inspectDraft('article',raw+'Change');
  for(let i=0;i<plan.length;i++){basic['check-'+i]='yes';basic['check-note-'+i]='Evidence'}
  for(const s of draft.sources){basic['source-'+s.key]='yes';basic['source-note-'+s.key]='Evidence'}
  assert.equal((await call(p+'/review',actors.reviewer,basic)).status,303);assert.equal(doc().status,'approved');assert.equal(JSON.parse(sql.prepare('SELECT evidence_json FROM editorial_reviews WHERE id=?').get(doc().current_review_id).evidence_json).releaseScope,'restricted');
  assert.equal((await call(p+'/candidate',actors.reviewer,{...version(),target:'public',publicCopy:'yes'})).status,403);
  assert.equal((await call(p+'/candidate',actors.owner,version())).status,403);
  const exported=await call(p+'/candidate',actors.owner,{...version(),target:'public',publicCopy:'yes'});
  assert.equal(exported.status,200);assert.match(exported.headers.get('content-disposition'),/test-note\.md/);
  const releaseId=exported.headers.get('x-rr-release-id'),manifestHash=exported.headers.get('x-rr-contract-sha256');
  assert.match(manifestHash,/^[a-f0-9]{64}$/);
  const manifestResponse=await call(p+'/contract?release='+releaseId,actors.owner);
  assert.equal(manifestResponse.status,200);assert.equal(manifestResponse.headers.get('x-rr-contract-sha256'),manifestHash);
  const manifest=await manifestResponse.json();
  assert.equal(manifest.state,'prepared-not-published');assert.equal(manifest.target,'public');assert.equal(manifest.publicPath,'/education/test-note/');assert.equal(manifest.destination,'src/content/articles/test-note.md');
  assert.equal(manifest.artifactSha256,exported.headers.get('x-rr-candidate-sha256'));
  assert.equal(manifest.revisionSha256,doc().current_revision_hash);assert.equal(manifest.reviewId,doc().current_review_id);
  assert.equal((await call(p+'/contract?release='+releaseId,actors.reviewer)).status,403);
  assert.equal((await call(p+'/candidate',actors.owner,{...version(),target:'premium',premiumCopy:'yes'})).status,409);
  assert.equal((await call(p+'/candidate',actors.owner,{...version(),target:'public',publicCopy:'yes',premiumCopy:'yes'})).status,403);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM editorial_release_contracts').get().n,1);
  assert.match(await (await call(p+'?view=release',actors.owner)).text(),/Download private manifest/);
  assert.match(await (await call(p+'?view=history',actors.owner)).text(),/Current review/);
  assert.match(await (await call(p+'?view=settings',actors.owner)).text(),/Reopen approved draft/);
  assert.equal((await call(p+'?view=edit',actors.owner)).status,404);
  const candidate=await exported.text();assert.match(candidate,/draft: false/);assert.match(candidate,/reviewer: Synthetic reviewer/);assert.ok(!candidate.includes('Verified for test'));
  assert.equal((await call(p+'/edit',actors.owner,{...version(),raw:raw+'Edit locked'})).status,403);
  assert.equal((await call(p+'/reopen',actors.owner,{...version(),reason:'Correction'})).status,303);assert.equal(doc().status,'draft');
  assert.equal((await call(p+'/candidate',actors.owner,{...version(),target:'public',publicCopy:'yes'})).status,403);
  assert.equal((await call(p+'/submit',actors.author,version())).status,303);
  assert.equal((await call(p+'/review',actors.reviewer,basic)).status,409,'Earlier review form must fail after reopening and resubmission');
  sql.exec("UPDATE staff_accounts SET status='disabled' WHERE id='author'");
  assert.equal((await call(p+'/edit',actors.author,{...version(),raw:raw+'Disabled'})).status,409);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM editorial_reviews').get().n,1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM publication_requests').get().n,0);
  // Prepare a separate private-only document and reject a duplicate reserved slug.
  const originalId=doc().id;
  for(const [slug,target,expected] of [['test-note','public',409],['private-note','premium',200]]){
   const draftRaw=raw.replace('slug: test-note','slug: '+slug).replace('title: Synthetic note','title: Separate '+slug);
   const made=await call('/studio/create',actors.owner,{kind:'article',raw:draftRaw,issues:''});
   assert.equal(made.status,303);
   const route=made.headers.get('location'),newId=route.split('/').pop();
   const current=()=>sql.prepare('SELECT * FROM editorial_documents WHERE id=?').get(newId);
   const v=()=>({hash:current().current_revision_hash,plan:current().review_plan_hash,status:current().status,generation:String(current().generation)});
   assert.equal((await call(route+'/submit',actors.owner,v())).status,303);
   const review={...v(),reviewerName:'Synthetic owner',summary:'Verified privately',confirm:'yes',solo:'yes',decision:'approved',releaseScope:target==='public'?'public-release':'premium-release'};
   const issues=JSON.parse(current().review_plan_json),draft=await inspectDraft('article',draftRaw);
   for(let i=0;i<issues.length;i++){review['check-'+i]='yes';review['check-note-'+i]='Evidence'}
   for(const source of draft.sources){review['source-'+source.key]='yes';review['source-note-'+source.key]='Evidence'}
   const {releaseScope,...legacyReview}=review;
   assert.equal((await call(route+'/review',actors.owner,{...legacyReview,publicReleaseApproved:'yes',premiumReleaseApproved:'yes'})).status,422);
   assert.equal((await call(route+'/review',actors.owner,{...review,publicReleaseApproved:'yes'})).status,422);
   assert.equal((await call(route+'/review',actors.owner,{...review,releaseScope:'invalid'})).status,422);
   const duplicated=new URLSearchParams(review);duplicated.append('releaseScope','restricted');
   const duplicateResponse=await editorialRoute(new Request(site+route+'/review',{method:'POST',headers:{origin:site,'content-type':'application/x-www-form-urlencoded'},body:duplicated}),DB,actors.owner,1700000000);
   assert.equal(duplicateResponse.status,400);
   assert.equal(current().status,'in-review');
   assert.equal((await call(route+'/review',actors.owner,review)).status,303);
   assert.equal(JSON.parse(sql.prepare('SELECT evidence_json FROM editorial_reviews WHERE id=?').get(current().current_review_id).evidence_json).releaseScope,target==='public'?'public-release':'premium-release');
   const prepared=await call(route+'/candidate',actors.owner,{...v(),target,...(target==='public'?{publicCopy:'yes'}:{premiumCopy:'yes'})});
   assert.equal(prepared.status,expected);
   if(target==='premium'){
    const body=await prepared.text(),record=JSON.parse(body);
    assert.equal(record.target,'premium');assert.equal(record.publicPath,null);assert.equal(record.destination,null);assert.equal(record.artifactSha256,null);assert.doesNotMatch(body,/alert\(1\)|Verified privately|Synthetic source/);
    assert.equal((await call(route+'/candidate',actors.owner,{...v(),target:'public',publicCopy:'yes'})).status,409);
    assert.equal((await call(p+'/contract?release='+record.releaseId,actors.owner)).status,404);
   }
  }
  assert.doesNotMatch(await (await call('/studio/documents',actors.reviewer)).text(),/Separate private-note|Separate test-note|Download private manifest/);
  assert.match(await (await call('/studio/documents',actors.owner)).text(),/Separate private-note/);
  assert.equal((await call('/studio/documents?q=%3Cscript%3E',actors.owner)).status,200);
  assert.doesNotMatch(await (await call('/studio/documents?q=%3Cscript%3E',actors.owner)).text(),/<script>/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM editorial_release_contracts').get().n,2);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM editorial_release_identities').get().n,2);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM publication_requests').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM studio_mutation_guards').get().n,0);
  assert.ok(sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n>=7);
  {
  // Independent, explicitly public-approved standard release. Only synthetic
  // fixture observations are inserted; no live provider or member database.
  const standardRaw=raw.replace('slug: test-note','slug: standard-observation').replace('title: Synthetic note','title: Standard observation');
  const standardCreated=await call('/studio/create',actors.owner,{kind:'article',raw:standardRaw,issues:''});
  assert.equal(standardCreated.status,303);
  const standardRoute=standardCreated.headers.get('location'),standardId=standardRoute.split('/').pop();
  const current=()=>sql.prepare('SELECT * FROM editorial_documents WHERE id=?').get(standardId);
  const v=()=>({hash:current().current_revision_hash,plan:current().review_plan_hash,status:current().status,generation:String(current().generation)});
  assert.equal((await call(standardRoute+'/submit',actors.owner,v())).status,303);
  const review={...v(),reviewerName:'Synthetic owner',summary:'Verified fixture',confirm:'yes',solo:'yes',decision:'approved',releaseScope:'public-release'};
  for(const [i] of JSON.parse(current().review_plan_json).entries()){review['check-'+i]='yes';review['check-note-'+i]='Evidence'}
  for(const source of (await inspectDraft('article',standardRaw)).sources){review['source-'+source.key]='yes';review['source-note-'+source.key]='Evidence'}
  assert.equal((await call(standardRoute+'/review',actors.owner,review)).status,303);
  assert.match(await (await call(standardRoute+'?view=release',actors.owner)).text(),/Prepare public candidate/);
  const prepared=await call(standardRoute+'/candidate',actors.owner,{...v(),target:'public',publicCopy:'yes'});
  assert.equal(prepared.status,200);
  const rid=prepared.headers.get('x-rr-release-id'),contractHash=prepared.headers.get('x-rr-contract-sha256');
  const manifest=await (await call(standardRoute+'/contract?release='+rid,actors.owner)).json();
  assert.match(await (await call(standardRoute+'?view=release',actors.owner)).text(),/Current manifest available/);
  const observed=1700000000,commit='b'.repeat(40);
  const receipt={schema:'rr.public-deployment-receipt.v1',state:'observed-deployed',releaseId:rid,contractSha256:contractHash,artifactSha256:manifest.artifactSha256,publicPath:manifest.publicPath,project:'ruleandratio',mergeCommit:commit,deployment:{id:'fixture-standard',endedOn:new Date((observed-10)*1000).toISOString()},proofSha256:'c'.repeat(64),htmlSha256:'d'.repeat(64),observedAt:new Date(observed*1000).toISOString()};
  const receiptJson=JSON.stringify(receipt),receiptHash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(receiptJson))).toString('hex');
  sql.prepare('INSERT INTO editorial_public_deployment_receipts(receipt_sha256,release_id,deployment_id,merge_commit,observed_at,recorded_at,receipt_json) VALUES (?,?,?,?,?,?,?)').run(receiptHash,rid,receipt.deployment.id,commit,observed,observed,receiptJson);
  const verifiedPage=await (await call(standardRoute+'?view=release',actors.owner)).text();
  assert.match(verifiedPage,/Published · verified/);assert.match(verifiedPage,/Standard public release/);assert.match(verifiedPage,/Catalogue verification and recovery/);assert.ok(verifiedPage.includes(receiptHash));assert.doesNotMatch(verifiedPage,/Prepare public candidate/);
  assert.match(await (await call(standardRoute+'?view=history',actors.owner)).text(),/Matches current approval/);
  assert.equal((await call(standardRoute+'?view=release',actors.reviewer)).status,404);
  assert.equal(current().status,'approved');
  }

 }finally{sql.close()}
});

test('featured media is revision-bound, private to assigned staff, reviewed and blocked from release',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
 for(const file of ['0001_identity_and_editorial.sql','0002_authentication.sql','0003_editorial_workspace.sql','0004_editorial_generation.sql','0007_current_review.sql','0014_publication_release_contract.sql','0018_staff_media_library.sql','0020_staff_media_metadata.sql','0015_public_deployment_receipts.sql','0021_inline_deployment_receipts.sql','0023_featured_deployment_receipts.sql'])sql.exec(readFileSync(new URL('../studio/migrations/'+file,import.meta.url),'utf8'));
 const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 const actors={};for(const [id,role] of [['owner','owner'],['author','author'],['reviewer','reviewer'],['other','reviewer']]){actors[id]={id,role,status:'active',kind:'staff'};sql.prepare('INSERT INTO staff_accounts(id,issuer,subject,role,status,created_at) VALUES (?,?,?,?,?,?)').run(id,'issuer',id,role,'active',1)}
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW4sAAAAASUVORK5CYII=','base64');
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex'),mediaId=crypto.randomUUID(),unusedId=crypto.randomUUID();
 for(const [id,title] of [[mediaId,'Selected image'],[unusedId,'Unrelated private image']])sql.prepare('INSERT INTO staff_media_assets(id,sha256,mime,bytes,width,height,title,alt_text,caption,credit,rights_note,uploaded_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,digest,'image/png',bytes.length,1,1,title,'A test image','Caption','Credit','Own work','owner',1);
 sql.exec('INSERT INTO staff_media_metadata SELECT id,1,title,alt_text,caption,credit,rights_note,uploaded_by,created_at FROM staff_media_assets');
 const bucket={async get(key){return key==='private/'+mediaId?{size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}:null}};
 const call=(p,actor,body)=>editorialRoute(new Request(site+p,body?{method:'POST',headers:{origin:site,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)}:{}),DB,actor,1700000000,bucket);
 const injected=raw.replace('draft: true','draft: true\nfeaturedMedia:\n  id: '+mediaId+'\n  sha256: '+digest);
 assert.equal((await call('/studio/create',actors.owner,{kind:'article',raw:injected})).status,422);
 const createFields={kind:'article',mode:'structured',title:'Initial featured image test',description:'Test only',slug:'initial-featured-image',type:'education',author:'Synthetic author',authorType:'Person',jurisdiction:'TEST ONLY','subject-msme-law':'yes',body:'Initial article body.','featured-media':mediaId+':1'};
 const createPage=await call('/studio/create',actors.owner);
 assert.match(createPage.headers.get('content-security-policy'),/img-src 'self'/);
 assert.match(await createPage.text(),/data-open-featured-picker/);
 assert.equal((await call('/studio/create',actors.author,createFields)).status,403);
 assert.equal((await call('/studio/create',actors.reviewer,createFields)).status,403);
 assert.equal((await call('/studio/create',actors.owner,{kind:'article',raw,'featured-media':mediaId+':1'})).status,422);
 assert.equal((await call('/studio/create',actors.owner,{...createFields,'featured-media':mediaId+':2'})).status,422);
 assert.equal((await call('/studio/create',actors.owner,{...createFields,'featured-media':unusedId+':1'})).status,503);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM editorial_documents').get().n,0);
 const initial=await call('/studio/create',actors.owner,createFields);assert.equal(initial.status,303);
 const initialPath=initial.headers.get('location'),initialId=initialPath.split('/').pop();
 const initialDoc=sql.prepare('SELECT * FROM editorial_documents WHERE id=?').get(initialId);
 const initialRevision=sql.prepare('SELECT * FROM editorial_revisions WHERE document_id=?').get(initialId);
 assert.equal(initialDoc.status,'draft');assert.equal(initialDoc.current_review_id,null);
 assert.equal(initialDoc.current_revision_hash,initialRevision.sha256);
 assert.deepEqual((await inspectDraft('article',initialRevision.content)).data.featuredMedia,{id:mediaId,sha256:digest,version:1});
 assert.equal((await call(initialPath+'/featured-image?revision='+initialRevision.sha256,actors.owner)).status,200);
 assert.equal((await call(initialPath+'/featured-image?revision='+initialRevision.sha256,actors.author)).status,404);

 const made=await call('/studio/create',actors.owner,{kind:'article',raw});assert.equal(made.status,303);
 const p=made.headers.get('location'),id=p.split('/').pop(),doc=()=>sql.prepare('SELECT * FROM editorial_documents WHERE id=?').get(id);
 const version=()=>({hash:doc().current_revision_hash,plan:doc().review_plan_hash,status:doc().status,generation:String(doc().generation)});
 const fields=()=>({...version(),mode:'structured',title:'Synthetic note',description:'Test only',slug:'test-note',type:'education',author:'Synthetic author',authorType:'Person',jurisdiction:'TEST ONLY','subject-msme-law':'yes',body:'## Test\n\nSynthetic body.','authority-0-title':'Synthetic source','authority-0-url':'https://example.invalid/law','authority-0-kind':'primary','authority-0-pinpoint':'Section 1'});
 assert.equal((await call(p+'/assign',actors.owner,{...version(),staffId:'author',operation:'grant'})).status,303);
 assert.equal((await call(p+'/assign',actors.owner,{...version(),staffId:'reviewer',operation:'grant'})).status,303);
 const marker=(id,v=1)=>'[[rr-inline-image:'+id+':'+v+']]';
 const inlineBody='First paragraph.\n\n'+marker(mediaId)+'\n\nLast paragraph.';
 assert.equal((await call('/studio/create',actors.owner,{kind:'article',raw:raw+'\n\n'+marker(mediaId)+'\n'})).status,422);
 assert.equal((await call(p+'/edit',actors.author,{...fields(),body:inlineBody})).status,422);
 assert.equal((await call(p+'/edit',actors.owner,{...fields(),body:marker(mediaId,2)})).status,422);
 assert.equal((await call(p+'/edit',actors.owner,{...fields(),body:marker(unusedId)})).status,503);
 assert.equal((await call(p+'/edit',actors.owner,{...fields(),body:inlineBody})).status,303);
 const held=version(),inlineDraft=await inspectDraft('article',sql.prepare('SELECT content FROM editorial_revisions WHERE document_id=? AND sha256=?').get(id,held.hash).content);
 assert.deepEqual(inlineDraft.data.inlineMedia,[{id:mediaId,sha256:digest,version:1}]);
 assert.equal(inlineDraft.inlineBound,true);
 const inlinePath=p+'/inline-image?revision='+held.hash+'&index=0';
 for(const role of ['owner','author','reviewer']){
  const response=await call(inlinePath,actors[role]);assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 }
 assert.equal((await call(inlinePath.replace('index=0','index=1'),actors.owner)).status,404);
 assert.equal((await call(inlinePath,actors.other)).status,404);
 assert.equal((await call(inlinePath.replace(held.hash,'a'.repeat(64)),actors.owner)).status,404);
 assert.equal((await call(initialPath+'/inline-image?revision='+initialRevision.sha256+'&index=0',actors.author)).status,404);
 assert.match(await (await call(p+'?view=edit',actors.owner)).text(),/Inline images require individual legal verification/);
 assert.equal((await call(p+'/submit',actors.owner,held)).status,303);
 const inlineReview={...version(),reviewerName:'Reviewer',summary:'Verified',confirm:'yes',decision:'approved',releaseScope:'restricted'};
 for(const [i] of JSON.parse(doc().review_plan_json).entries()){inlineReview['check-'+i]='yes';inlineReview['check-note-'+i]='Evidence'}
 for(const source of inlineDraft.sources){inlineReview['source-'+source.key]='yes';inlineReview['source-note-'+source.key]='Evidence'}
 assert.match(await (await call(p+'?view=review',actors.reviewer)).text(),/Inline image verification/);
 assert.equal((await call(p+'/review',actors.reviewer,inlineReview)).status,422);
 const confirmed={...inlineReview,'inline-confirm-0':'yes','inline-note-0':'Checked exact placement and rights'};
 assert.equal((await call(p+'/review',actors.reviewer,{...confirmed,releaseScope:'premium-release'})).status,422);
 assert.equal((await call(p+'/review',actors.reviewer,confirmed)).status,303);
 const inlineEv=JSON.parse(sql.prepare('SELECT evidence_json FROM editorial_reviews WHERE id=?').get(doc().current_review_id).evidence_json);
 assert.deepEqual(inlineEv.inlineMedia,[{occurrence:1,id:mediaId,sha256:digest,version:1,title:'Selected image',alt:'A test image',caption:'Caption',credit:'Credit',rights:'Own work',mime:'image/png',bytes:bytes.length,width:1,height:1,note:'Checked exact placement and rights'}]);
 assert.equal((await call(p+'/candidate',actors.owner,{...version(),target:'public',publicCopy:'yes'})).status,422);
 assert.equal((await call(p+'/candidate',actors.owner,{...version(),target:'premium',premiumCopy:'yes'})).status,422);
 assert.equal((await call(p+'/candidate',actors.owner,{...version(),target:'public',publicCopy:'yes',inlinePrep:'yes'})).status,422);
 assert.doesNotMatch(await (await call(p+'?view=release',actors.owner)).text(),/Prepare private inline media manifest/);
 assert.equal((await call(p+'/reopen',actors.owner,{...version(),reason:'Remove test image'})).status,303);
 assert.equal((await call(p+'/edit',actors.owner,{...fields(),body:inlineBody+'\n\n'+marker(mediaId)})).status,303);
 const repeated=await inspectDraft('article',sql.prepare('SELECT content FROM editorial_revisions WHERE document_id=? AND sha256=?').get(id,version().hash).content);
 assert.equal(repeated.inlineRefs.length,2);assert.equal(repeated.data.inlineMedia.length,1);
 assert.equal((await call(p+'/submit',actors.owner,version())).status,303);
 const repeatedReview={...confirmed,...version(),releaseScope:'public-release','inline-confirm-1':'yes','inline-note-1':'Checked second placement'};
 assert.equal((await call(p+'/review',actors.reviewer,repeatedReview)).status,303);
 assert.match(await (await call(p+'?view=release',actors.owner)).text(),/Prepare private inline media manifest/);
 const inlineRequest={...version(),target:'public',publicCopy:'yes',inlinePrep:'yes'};
 assert.equal((await call(p+'/candidate',actors.author,inlineRequest)).status,403);
 assert.equal((await call(p+'/candidate',actors.owner,{...inlineRequest,mediaPrep:'yes'})).status,422);
 assert.equal((await call(p+'/candidate',actors.owner,{...inlineRequest,target:'premium',premiumCopy:'yes',publicCopy:'no'})).status,403);
 const preparedInline=await call(p+'/candidate',actors.owner,inlineRequest);
 assert.equal(preparedInline.status,200);assert.match(preparedInline.headers.get('content-type'),/application\/json/);
 const inlineBytes=Buffer.from(await preparedInline.arrayBuffer()),inlineManifest=parseInlinePreparation(inlineBytes);
 assert.equal(inlineManifest.placements.length,2);assert.equal(inlineManifest.featured,null);
 assert.equal(inlineManifest.placements[0].image.id,mediaId);
 assert.throws(()=>parseManifest(inlineBytes));
 const inlineRow=sql.prepare(releaseRowQuery(inlineManifest.releaseId)).get();
 const inlineAsset=sql.prepare('SELECT a.id,a.sha256,a.mime,a.bytes,a.width,a.height,m.version,m.title,m.alt_text,m.caption,m.credit,m.rights_note FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id WHERE a.id=? AND m.version=1').get(mediaId);
 await validateInlinePreparation(inlineBytes,inlineRow,[inlineAsset]);
 await assert.rejects(validateInlinePreparation(inlineBytes,{...inlineRow,generation:inlineRow.generation+1},[inlineAsset]),/stale/);
 await assert.rejects(validateInlinePreparation(inlineBytes,{...inlineRow,requester_status:'disabled'},[inlineAsset]),/no longer authorised/);
 await assert.rejects(validateInlinePreparation(inlineBytes,inlineRow,[{...inlineAsset,credit:'Changed'}]),/per-placement/);
 assert.equal(await (await call(p+'/contract?release='+inlineManifest.releaseId,actors.owner)).text(),inlineBytes.toString());
 const control=await (await call(p+'?view=release',actors.owner)).text();assert.match(control,/Publication control/);assert.match(control,/Current manifest available/);assert.match(control,/Download current private manifest/);assert.ok(control.includes(inlineManifest.releaseId));
 // Simulate a staff ledger entry only in this isolated SQLite fixture.
 const receiptTime=1700000000;
 const receipt={schema:'rr.inline-media-deployment-receipt.v2',state:'observed-deployed',releaseId:inlineManifest.releaseId,preparationSha256:inlineRow.contract_sha256,packageSha256:'a'.repeat(64),revisionSha256:inlineManifest.revisionSha256,reviewId:inlineManifest.reviewId,publicPath:inlineManifest.publicPath,prNumber:1,prHead:'b'.repeat(40),mergeCommit:'c'.repeat(40),deploymentCommit:'d'.repeat(40),project:'ruleandratio',deployment:{id:'fixture-deployment',endedOn:new Date((receiptTime-10)*1000).toISOString()},artifacts:[{},{}],images:[{}],proofSha256:'e'.repeat(64),htmlSha256:'f'.repeat(64),observedAt:new Date(receiptTime*1000).toISOString()};
 const receiptJson=JSON.stringify(receipt),receiptHash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(receiptJson)),receiptDigest=Buffer.from(receiptHash).toString('hex');
 assert.doesNotMatch(await (await call(p,actors.owner)).text(),/Published · verified/);
 sql.prepare('INSERT INTO editorial_inline_deployment_receipts(receipt_sha256,release_id,deployment_id,merge_commit,deployment_commit,observed_at,recorded_at,receipt_json) VALUES (?,?,?,?,?,?,?,?)').run(receiptDigest,receipt.releaseId,receipt.deployment.id,receipt.mergeCommit,receipt.deploymentCommit,receiptTime,receiptTime,receiptJson);
 for(const role of ['owner','author','reviewer']){
  const html=await (await call(p,actors[role])).text();
  assert.match(html,/Published · verified/);assert.ok(html.includes('https://ruleandratio.in'+receipt.publicPath));assert.match(html,/Last verified \(UTC\)/);
  assert.equal(html.includes(receiptDigest),role==='owner');
 }
 assert.equal((await call(p,actors.other)).status,404);
 for(const route of ['/studio','/studio/documents'])assert.match(await (await call(route,actors.owner)).text(),/Published · verified/);
 const publishedControl=await (await call(p+'?view=release',actors.owner)).text();assert.match(publishedControl,/No new release is necessary/);assert.match(publishedControl,/Catalogue verification and recovery/);assert.match(publishedControl,/Not independently confirmed/);assert.match(publishedControl,/public-member-catalogue-sync\.mjs/);assert.doesNotMatch(await (await call(p,actors.author)).text(),/Catalogue verification and recovery|public-member-catalogue-sync\.mjs/);assert.doesNotMatch(publishedControl,/Prepare private inline media manifest/);
 for(const role of ['owner','author','reviewer']){
  const verifiedList=await (await call('/studio/documents?delivery=verified',actors[role])).text();
  assert.match(verifiedList,/1 matching publication/);assert.ok(verifiedList.includes(p));assert.ok(!verifiedList.includes(initialPath));
  const unverifiedList=await (await call('/studio/documents?delivery=unverified',actors[role])).text();
  assert.match(unverifiedList,role==='owner'?/1 matching publication/:/0 matching publications/);
  assert.equal(unverifiedList.includes(initialPath),role==='owner');assert.ok(!unverifiedList.includes(p));
 }
 assert.match(await (await call('/studio/documents?delivery=verified',actors.other)).text(),/0 matching publications/);
 assert.equal((await call('/studio/documents?delivery=invalid',actors.owner)).status,400);
 assert.match(await (await call('/studio',actors.owner)).text(),/delivery=verified[^>]*><span>Published · verified<\/span><strong>1<\/strong>/);
 assert.equal(doc().status,'approved');
 const historyPath=p+'?view=history';
 const addObservation=async(n,valid=true)=>{
  const time=receiptTime-n,updated={...receipt,deployment:{...receipt.deployment,id:'fixture-deployment-'+n,endedOn:new Date((time-10)*1000).toISOString()},observedAt:new Date(time*1000).toISOString()};
  const json=JSON.stringify(updated),hash=valid?Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json))).toString('hex'):'9'.repeat(64);
  sql.prepare('INSERT INTO editorial_inline_deployment_receipts(receipt_sha256,release_id,deployment_id,merge_commit,deployment_commit,observed_at,recorded_at,receipt_json) VALUES (?,?,?,?,?,?,?,?)').run(hash,updated.releaseId,updated.deployment.id,updated.mergeCommit,updated.deploymentCommit,time,time,json);
  return hash;
 };
 const older=[];for(let n=1;n<=11;n++)older.push(await addObservation(n,n!==10));
 for(const role of ['owner','author','reviewer']){
  const res=await call(historyPath,actors[role]);assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/);
  const html=await res.text();assert.match(html,/Publication and deployment history/);assert.match(html,/Latest recorded observation/);
  assert.equal((html.match(/class="deployment-event"/g)??[]).length,10);
  assert.equal(html.includes(receiptDigest),role==='owner');assert.equal(html.includes('fixture-deployment'),role==='owner');
  assert.equal(html.includes(older[0]),role==='owner');assert.ok(!html.includes(older[10]));
  assert.match(html,/Older observations/);assert.match(html,/Matches current approval/);
  const second=await (await call(historyPath+'&deploymentPage=2',actors[role])).text();assert.equal((second.match(/class="deployment-event"/g)??[]).length,2);
  assert.match(second,/Newer observations/);assert.doesNotMatch(second,/Latest recorded observation/);
  assert.match(second,/Recorded observation could not be validated/);assert.ok(!second.includes('9'.repeat(64)));assert.ok(!second.includes('fixture-deployment-10'));
  assert.equal(second.includes(older[10]),role==='owner');
 }
 assert.equal((await call(historyPath,actors.other)).status,404);
 assert.equal((await call(historyPath+'&deploymentPage=invalid',actors.owner)).status,400);
 assert.equal((await call(historyPath+'&deploymentPage=10000',actors.owner)).status,400);
 assert.equal((await call(historyPath,{kind:'member',id:'m',status:'active'})).status,403);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM editorial_inline_deployment_receipts').get().n,12);
 assert.equal(doc().status,'approved');

 assert.equal((await call(p+'/reopen',actors.owner,{...version(),reason:'Continue featured image regression'})).status,303);
 const historyAfterReopen=await (await call(historyPath,actors.owner)).text();assert.match(historyAfterReopen,/Historical approval \/ revision/);assert.doesNotMatch(historyAfterReopen,/Matches current approval/);
 const reopenedHtml=await (await call(p,actors.owner)).text();assert.match(reopenedHtml,/Earlier revision verified/);assert.doesNotMatch(reopenedHtml,/Published · verified/);
 assert.match(await (await call('/studio/documents',actors.owner)).text(),/Earlier revision verified/);
 assert.match(await (await call('/studio/documents?delivery=earlier',actors.owner)).text(),/1 matching publication/);
 assert.match(await (await call('/studio/documents?delivery=verified',actors.owner)).text(),/0 matching publications/);
 assert.match(await (await call(p+'?view=release',actors.owner)).text(),/Updating or replacing an existing public article requires a separate controlled workflow/);
 assert.equal(sql.prepare(releaseRowQuery(inlineManifest.releaseId)).get(),undefined);
 await assert.rejects(validateInlinePreparation(inlineBytes,undefined,[inlineAsset]),/does not match/);
 assert.equal((await call(p+'/edit',actors.owner,fields())).status,303);
 assert.equal((await call(inlinePath,actors.owner)).status,404);
 const old=version();
 assert.equal((await call(p+'/edit',actors.author,{...fields(),'featured-media':mediaId+':1'})).status,422);
 assert.equal((await call(p+'/edit',actors.owner,{...old,raw:injected})).status,422);
 assert.equal((await call(p+'/edit',actors.owner,{...fields(),'featured-media':unusedId+':1'})).status,503);
 assert.equal((await call(p+'/edit',actors.owner,{...fields(),'featured-media':mediaId+':1'})).status,303);
 assert.notEqual(doc().current_revision_hash,old.hash);
 const content=()=>sql.prepare('SELECT content FROM editorial_revisions WHERE document_id=? AND sha256=?').get(id,doc().current_revision_hash).content;
 const current=await inspectDraft('article',content());assert.deepEqual(current.data.featuredMedia,{id:mediaId,sha256:digest,version:1});
 const imagePath=p+'/featured-image?revision='+current.hash;
 sql.prepare('INSERT INTO staff_media_metadata(asset_id,version,title,alt_text,caption,credit,rights_note,edited_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(mediaId,2,'New version title','New alt','New caption','New credit','New rights','owner',2);
 assert.match(await (await call(p,actors.reviewer)).text(),/Own work/);assert.doesNotMatch(await (await call(p,actors.reviewer)).text(),/New rights/);
 for(const role of ['owner','author','reviewer']){
  const response=await call(imagePath,actors[role]);assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 }
 assert.equal((await call(imagePath,actors.other)).status,404);
 assert.equal((await call(p+'/featured-image?revision='+old.hash,actors.owner)).status,404);
 assert.doesNotMatch(await (await call(p+'?view=edit',actors.author)).text(),/Unrelated private image/);
 assert.match(await (await call(p+'?view=edit',actors.owner)).text(),/Unrelated private image/);
 assert.equal((await call(p+'/edit',actors.author,{...version(),raw:raw+'Changed'})).status,422);
 assert.equal((await call(p+'/edit',actors.author,{...fields(),body:'New body'})).status,303);
 assert.deepEqual((await inspectDraft('article',content())).data.featuredMedia,{id:mediaId,sha256:digest,version:1});
 assert.equal((await call(imagePath,actors.owner)).status,404);
 assert.equal((await call(p+'/submit',actors.author,version())).status,303);
 const reviewPage=await call(p+'?view=review',actors.reviewer);assert.match(reviewPage.headers.get('content-security-policy'),/img-src 'self'/);assert.match(await reviewPage.text(),/Featured image verification/);
 const draft=await inspectDraft('article',content()),review={...version(),reviewerName:'Reviewer',summary:'Verified',confirm:'yes',decision:'approved',releaseScope:'public-release'};
 for(const [i] of JSON.parse(doc().review_plan_json).entries()){review['check-'+i]='yes';review['check-note-'+i]='Evidence'}
 for(const source of draft.sources){review['source-'+source.key]='yes';review['source-note-'+source.key]='Evidence'}
 assert.equal((await call(p+'/review',actors.reviewer,review)).status,422);
 assert.equal((await call(p+'/review',actors.reviewer,{...review,'featured-confirm':'yes','featured-note':'Image rights checked'})).status,303);
 assert.deepEqual(JSON.parse(sql.prepare('SELECT evidence_json FROM editorial_reviews WHERE id=?').get(doc().current_review_id).evidence_json).featuredMedia,{id:mediaId,sha256:digest,version:1,note:'Image rights checked'});
 assert.equal((await call(p+'/candidate',actors.owner,{...version(),target:'public',publicCopy:'yes'})).status,422);
 assert.match(await (await call(p+'?view=release',actors.owner)).text(),/Updating or replacing an existing public article requires a separate controlled workflow/);
 assert.doesNotMatch(await (await call(p+'?view=release',actors.owner)).text(),/Prepare private media manifest/);
 const request={...version(),target:'public',publicCopy:'yes',mediaPrep:'yes'};
 assert.equal((await call(p+'/candidate',actors.author,request)).status,403);
 assert.equal((await call(p+'/candidate',actors.owner,{...request,publicCopy:'no'})).status,403);
 const prepared=await call(p+'/candidate',actors.owner,request);
 assert.equal(prepared.status,200);assert.match(prepared.headers.get('content-type'),/application\/json/);
 const manifestBytes=Buffer.from(await prepared.arrayBuffer()),manifest=JSON.parse(manifestBytes.toString());
 assert.equal(manifest.schema,'rr.media-preparation.v1');assert.equal(manifest.image.version,1);assert.equal(manifest.image.rights,'Own work');
 assert.equal(manifest.image.id,mediaId);assert.equal(manifest.revisionSha256,doc().current_revision_hash);
 assert.throws(()=>parseManifest(manifestBytes),/Only a prepared public release manifest/);
 const row=sql.prepare(releaseRowQuery(manifest.releaseId)).get();
 const asset=sql.prepare('SELECT a.id,a.sha256,a.mime,a.bytes,a.width,a.height,m.version,m.title,m.alt_text,m.caption,m.credit,m.rights_note FROM staff_media_assets a JOIN staff_media_metadata m ON m.asset_id=a.id WHERE a.id=? AND m.version=1').get(mediaId);
 await validateMediaPreparation(manifestBytes,row,asset);
 await assert.rejects(validateMediaPreparation(manifestBytes,{...row,evidence_json:JSON.stringify({...JSON.parse(row.evidence_json),releaseScope:'restricted'})},asset),/explicit public review/);
 await assert.rejects(validateMediaPreparation(manifestBytes,{...row,evidence_json:JSON.stringify({...JSON.parse(row.evidence_json),featuredMedia:{...JSON.parse(row.evidence_json).featuredMedia,version:2}})},asset),/exact featured image evidence/);
 await assert.rejects(validateMediaPreparation(manifestBytes,{...row,requester_role:'author'},asset),/no longer authorised/);

 await assert.rejects(validateMediaPreparation(manifestBytes,{...row,reviewer_status:'disabled'},asset),/no longer authorised/);
 await assert.rejects(validateMediaPreparation(manifestBytes,{...row,generation:row.generation+1},asset),/stale/);
 await assert.rejects(validateMediaPreparation(manifestBytes,row,{...asset,version:2}),/Exact registered/);
 await assert.rejects(validateMediaPreparation(manifestBytes,row,{...asset,alt_text:'Changed'}),/binding differs/);
 await assert.rejects(validateMediaPreparation(Buffer.from(JSON.stringify({...manifest,profile:'other'})),row,asset),/Expected a private/);
 assert.equal((await call(p+'/contract?release='+manifest.releaseId,actors.reviewer)).status,403);
 assert.equal(await (await call(p+'/contract?release='+manifest.releaseId,actors.owner)).text(),manifestBytes.toString());
 // The featured ledger shares the same scoped history projection. The inline
 // observation is intentionally retained as historical evidence on this doc.
 const featuredReceipt={schema:'rr.media-deployment-receipt.v2',state:'observed-deployed',releaseId:manifest.releaseId,preparationSha256:row.contract_sha256,packageSha256:'a'.repeat(64),revisionSha256:manifest.revisionSha256,reviewId:manifest.reviewId,publicPath:manifest.publicPath,mergeCommit:'b'.repeat(40),deploymentCommit:'c'.repeat(40),project:'ruleandratio',deployment:{id:'fixture-featured',endedOn:new Date((receiptTime-10)*1000).toISOString()},artifacts:[{},{},{}],images:[{},{}],proofSha256:'d'.repeat(64),htmlSha256:'e'.repeat(64),observedAt:new Date(receiptTime*1000).toISOString()};
 const featuredReceiptJson=JSON.stringify(featuredReceipt),featuredReceiptHash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(featuredReceiptJson))).toString('hex');
 sql.prepare('INSERT INTO editorial_featured_deployment_receipts(receipt_sha256,release_id,deployment_id,merge_commit,deployment_commit,observed_at,recorded_at,receipt_json) VALUES (?,?,?,?,?,?,?,?)').run(featuredReceiptHash,manifest.releaseId,featuredReceipt.deployment.id,featuredReceipt.mergeCommit,featuredReceipt.deploymentCommit,receiptTime,receiptTime,featuredReceiptJson);
 const featuredHistory=await (await call(historyPath,actors.owner)).text();
 assert.match(featuredHistory,/fixture-featured/);assert.ok(featuredHistory.includes(featuredReceiptHash));assert.match(featuredHistory,/Matches current approval/);
 assert.doesNotMatch(await (await call(historyPath,actors.author)).text(),/fixture-featured/);


 assert.equal((await call(p+'/reopen',actors.owner,{...version(),reason:'Remove test image'})).status,303);
 // Reopening clears current_review_id; the live inner join returns no row, so the validator fails closed before checking generation.
 assert.equal(sql.prepare(releaseRowQuery(manifest.releaseId)).get(),undefined);
 await assert.rejects(validateMediaPreparation(manifestBytes,undefined,asset),/Manifest does not match the private release record/);
 const prior=version();
 assert.equal((await call(p+'/edit',actors.owner,{...fields(),'featured-media':''})).status,303);
 assert.equal((await inspectDraft('article',content())).data.featuredMedia,undefined);
 assert.notEqual(doc().current_revision_hash,prior.hash);assert.equal(doc().current_review_id,null);
 assert.equal((await call(p+'/featured-image?revision='+prior.hash,actors.reviewer)).status,404);
 }finally{sql.close()}
});

test('all three ledger formats require exact hash and release binding, and never imply catalogue success',async()=>{
 const hash=async value=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))).toString('hex');
 const now=1700000000,revision='1'.repeat(64),plan='2'.repeat(64),artifact='3'.repeat(64),commit='4'.repeat(40),deploymentCommit='5'.repeat(40);
 const evidence_json=JSON.stringify({releaseScope:'public-release'}),evidenceHash=await hash(evidence_json);
 for(const [source,schema,contractSchema,contractState] of [
  ['standard','rr.public-deployment-receipt.v1','rr.release.v1','prepared-not-published'],
  ['featured','rr.media-deployment-receipt.v2','rr.media-preparation.v1','private-preparation-only'],
  ['inline','rr.inline-media-deployment-receipt.v2','rr.inline-media-preparation.v1','private-preparation-only']
 ]){
  const contract={schema:contractSchema,state:contractState,releaseId:'release',documentId:'document',revisionSha256:revision,reviewId:'review',generation:2,slug:'fixture',contentKey:'rr-document',publicPath:'/education/fixture/',target:'public',reviewPlanSha256:plan,reviewEvidenceSha256:evidenceHash,artifactSha256:artifact};
  const contract_json=JSON.stringify(contract),contract_sha256=await hash(contract_json);
  const receipt={schema,state:'observed-deployed',releaseId:'release',publicPath:contract.publicPath,project:'ruleandratio',mergeCommit:commit,deployment:{id:'fixture',endedOn:new Date((now-20)*1000).toISOString()},observedAt:new Date((now-10)*1000).toISOString(),proofSha256:'6'.repeat(64),htmlSha256:'7'.repeat(64),...(source==='standard'?{contractSha256:contract_sha256,artifactSha256:artifact}:{preparationSha256:contract_sha256,packageSha256:'8'.repeat(64),revisionSha256:revision,reviewId:'review',deploymentCommit,artifacts:source==='featured'?[{},{},{}]:[{},{}],images:source==='featured'?[{},{}]:[{}]})};
  const receipt_json=JSON.stringify(receipt),receipt_sha256=await hash(receipt_json);
  const row={release_source:source,contract_json,contract_sha256,receipt_json,receipt_sha256,release_id:'release',document_id:'document',release_revision:revision,release_review:'review',release_generation:2,slug:contract.slug,content_key:contract.contentKey,public_path:contract.publicPath,target:'public',doc_status:'approved',current_revision_hash:revision,current_review_id:'review',doc_generation:2,current_plan:plan,review_decision:'approved',review_revision:revision,review_plan:plan,evidence_json,merge_commit:commit,deployment_commit:source==='standard'?commit:deploymentCommit,deployment_id:'fixture',observed_at:now-10,recorded_at:now};
  const result=await projectPublication(row,now);assert.equal(result.status,'verified',source);assert.equal(result.source,source);assert.equal(result.catalogueStatus,undefined);
  assert.equal((await projectPublication({...row,doc_generation:3},now)).status,'earlier');
  assert.equal((await projectPublication({...row,evidence_json:JSON.stringify({releaseScope:'restricted'})},now)).status,'earlier');
  for(const invalid of [{receipt_sha256:'0'.repeat(64)},{contract_sha256:'0'.repeat(64)},{release_source:source==='inline'?'featured':'inline'},{target:'premium'},{recorded_at:now+1},{public_path:'https://example.invalid/'},{release_revision:'0'.repeat(64)}]){
   assert.deepEqual(await projectPublication({...row,...invalid},now),{status:'unverified'},source);
  }
  const misbound=JSON.stringify({...receipt,releaseId:'another-release'});
  assert.deepEqual(await projectPublication({...row,receipt_json:misbound,receipt_sha256:await hash(misbound)},now),{status:'unverified'});
 }
});
