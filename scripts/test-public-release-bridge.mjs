import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {releaseIdentity,releaseContract,publicCandidate} from '../studio/release-contract.mjs';
import {parseManifest,validatePublicRelease,checkCollision,releaseChildEnvironment,run} from './public-release-bridge.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const raw='---\ntitle: Synthetic public release\ndescription: Test only\nslug: bridge-fixture\ntype: education\nareas: [constitutional-law]\nauthor: Synthetic author\njurisdiction: TEST ONLY\ndraft: true\nsources:\n  - title: Synthetic source\n    url: https://example.invalid/source\n    kind: primary\n    pinpoint: Test paragraph\n---\nSynthetic content.\n';
async function fixture(scope='restricted',slug='bridge-fixture'){
 const content=raw.replace('slug: bridge-fixture','slug: '+slug);
 const draft=await inspectDraft('article',content),plan=['Primary source'],now=1700000000;
 const d={id:'test-document',kind:'article',status:'approved',generation:3,current_review_id:'test-review',current_revision_hash:draft.hash,review_plan_hash:sha(JSON.stringify(plan))};
 const review={id:'test-review',document_id:d.id,decision:'approved',revision_hash:draft.hash,review_plan_hash:d.review_plan_hash,created_at:now-60};
 const evidence={reviewerName:'Synthetic reviewer',summary:'Test only',releaseScope:scope,checks:[{label:plan[0],note:'Test evidence'}],sources:draft.sources.map(s=>({key:s.key,note:'Test source evidence'}))};
 const identity=releaseIdentity(d,draft,'public');
 const candidate=Buffer.from(publicCandidate(d,draft,review,evidence,now));
 const manifest=releaseContract({releaseId:'11111111-2222-4333-8444-555555555555',identity,document:d,draft,review,evidenceHash:sha(JSON.stringify(evidence)),candidateHash:sha(candidate),actorId:'test-owner',now});
 const mb=Buffer.from(JSON.stringify(manifest));
 const row={release_id:manifest.releaseId,document_id:d.id,contract_json:mb.toString(),contract_sha256:sha(mb),release_generation:d.generation,release_revision:draft.hash,release_review:review.id,release_actor:'test-owner',release_created:now,reserved_key:identity.contentKey,reserved_slug:identity.slug,reserved_target:'public',reserved_path:identity.publicPath,kind:d.kind,status:d.status,generation:d.generation,current_review_id:review.id,current_revision_hash:draft.hash,review_plan_hash:d.review_plan_hash,review_plan_json:JSON.stringify(plan),content,review_id:review.id,review_document:d.id,decision:'approved',review_revision:draft.hash,review_plan:d.review_plan_hash,review_created:review.created_at,evidence_json:JSON.stringify(evidence),reviewer_status:'active',reviewer_role:'reviewer',requester_status:'active',requester_role:'owner'};
 return {mb,candidate,row,identity,now};
}
test('bridge validates exact public bytes against current stored approval and blocks restricted PRs',async()=>{
 const {mb,candidate,row,now}=await fixture();
 assert.equal((await validatePublicRelease(mb,candidate,row,{now})).scope,'restricted');
 await assert.rejects(()=>validatePublicRelease(mb,candidate,row,{now,preparePR:true}),/fresh explicit/);
 const approved=await fixture('public-release');
 assert.equal((await validatePublicRelease(approved.mb,approved.candidate,approved.row,{now,preparePR:true})).scope,'public-release');
 for(const slug of ['editorial-workflow-test','premium-workflow-test','rr-test-fixture']){
  const reserved=await fixture('public-release',slug);
  await assert.rejects(()=>validatePublicRelease(reserved.mb,reserved.candidate,reserved.row,{now,preparePR:true}),/Reserved staging test/);
 }
 const legacy=await fixture(undefined); // default restricted remains fail closed
 await assert.rejects(()=>validatePublicRelease(legacy.mb,legacy.candidate,legacy.row,{now,preparePR:true}));
 await assert.rejects(()=>validatePublicRelease(mb,Buffer.concat([candidate,Buffer.from('changed')]),row,{now}),/Candidate bytes/);
 for(const patch of [{generation:4},{status:'draft'},{current_review_id:'new-review'},{reviewer_status:'disabled'},{requester_role:'author'},{reserved_path:'/research/bridge-fixture/'},{evidence_json:row.evidence_json.replace('Test evidence','Changed')},{contract_sha256:'0'.repeat(64)}]){
  await assert.rejects(()=>validatePublicRelease(mb,candidate,{...row,...patch},{now}));
 }
 const altered=Buffer.from(JSON.stringify({...JSON.parse(mb),target:'premium'}));
 assert.throws(()=>parseManifest(altered),/Only a prepared public/);
 assert.throws(()=>parseManifest(Buffer.from(JSON.stringify({...JSON.parse(mb),releaseId:"bad-id'"}))),/Only a prepared public/);
});
test('bridge rejects destination, nested slug, draft, statutory and generated-route collisions',async()=>{
 const {identity}=await fixture();
 const root=mkdtempSync(join(tmpdir(),'rr-collision-'));
 try{
  mkdirSync(join(root,'src/content/articles/nested'),{recursive:true});
  mkdirSync(join(root,'src/content/statutes'),{recursive:true});
  assert.equal(checkCollision(root,identity),join(root,identity.destination));
  const nested=join(root,'src/content/articles/nested/unrelated.md');
  writeFileSync(nested,raw);
  assert.throws(()=>checkCollision(root,identity),/slug collision/);rmSync(nested);
  const statute=join(root,'src/content/statutes/act.json');
  writeFileSync(statute,JSON.stringify({slug:identity.slug,draft:true}));
  assert.throws(()=>checkCollision(root,identity),/slug collision/);rmSync(statute);
  writeFileSync(join(root,identity.destination),'fixture');
  assert.throws(()=>checkCollision(root,identity),/destination already exists/);rmSync(join(root,identity.destination));
  mkdirSync(join(root,'dist',identity.publicPath.slice(1)),{recursive:true});
  writeFileSync(join(root,'dist',identity.publicPath.slice(1),'index.html'),'fixture');
  assert.throws(()=>checkCollision(root,identity),/generated route collision/);
 }finally{rmSync(root,{recursive:true,force:true})}
 assert.equal(releaseIdentity({id:'test-statute',kind:'statute'},{data:{slug:'test-act'}},'public').publicPath,'/bare-acts/acts/test-act/');
});

test('parent-only verification credentials never enter bridge subprocesses',()=>{
 const env={...process.env,RR_PAGES_READ_TOKEN:'fixture-read',rr_access_client_id:'fixture-id',RR_ACCESS_CLIENT_SECRET:'fixture-secret',Rr_D1_Write_Token:'fixture-write',RR_FIXTURE_KEEP:'retained'};
 const filtered=releaseChildEnvironment(env);
 for(const key of ['RR_PAGES_READ_TOKEN','rr_access_client_id','RR_ACCESS_CLIENT_SECRET','Rr_D1_Write_Token'])assert.equal(Object.hasOwn(filtered,key),false);
 assert.equal(filtered.RR_FIXTURE_KEEP,'retained');
 assert.equal(env.RR_PAGES_READ_TOKEN,'fixture-read');
 const out=run(process.execPath,['-e',"const denied=/^RR_(PAGES_READ_TOKEN|ACCESS_CLIENT_ID|ACCESS_CLIENT_SECRET|D1_WRITE_TOKEN)$/i; console.log(JSON.stringify({leaked:Object.keys(process.env).filter(k=>denied.test(k)),kept:process.env.RR_FIXTURE_KEEP}))"],process.cwd(),{env});
 assert.deepEqual(JSON.parse(out),{leaked:[],kept:'retained'});
});
