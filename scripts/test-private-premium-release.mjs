import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {sha} from './public-release-bridge.mjs';
import {inspectDraft} from '../studio/editorial-workspace.mjs';
import {releaseIdentity,releaseContract} from '../studio/release-contract.mjs';
import {validatePremium,premiumInsertSQL,existingPremium} from './private-premium-release.mjs';
const id='11111111-1111-1111-1111-111111111111',release='22222222-2222-2222-2222-222222222222',review='33333333-3333-3333-3333-333333333333',staff='44444444-4444-4444-4444-444444444444',now=1700000100;
const body='## Reviewed research\n\nPRIVATE-SYNTHETIC-MARKER.\n';
async function fixture(scope='premium-release',target='premium',slug='research-note',docId=id){
 const content='---\ntitle: Reviewed research\ndescription: Synthetic\nslug: '+slug+'\ntype: research\nareas: [constitutional-law]\nauthor: Test author\njurisdiction: India\ndraft: true\nsources:\n  - title: Primary source\n    url: https://example.invalid/authority\n    kind: primary\n    pinpoint: Section 1\n---\n'+body;
 const draft=await inspectDraft('article',content),plan=['Verify law'],planHash=sha(JSON.stringify(plan)),evidence=JSON.stringify({reviewerName:'Reviewer',summary:'PRIVATE REVIEW NOTES',checks:[{label:plan[0],note:'Private check'}],sources:draft.sources.map(s=>({key:s.key,note:'Private evidence'})),releaseScope:scope});
 const d={id:docId,kind:'article',status:'approved',generation:2,current_review_id:review,current_revision_hash:draft.hash,review_plan_hash:planHash},r={id:review,document_id:docId,decision:'approved',revision_hash:draft.hash,review_plan_hash:planHash,created_at:now-1},identity=releaseIdentity(d,draft,target);
 const m=releaseContract({releaseId:release,identity,document:d,draft,review:r,evidenceHash:sha(evidence),candidateHash:target==='public'?'a'.repeat(64):null,actorId:staff,now}),contract=JSON.stringify(m);
 return {release_id:release,document_id:docId,contract_json:contract,contract_sha256:sha(contract),release_generation:2,release_revision:draft.hash,release_review:review,release_actor:staff,release_created:now,reserved_key:identity.contentKey,reserved_slug:identity.slug,reserved_target:target,reserved_path:identity.publicPath,kind:d.kind,status:d.status,generation:d.generation,current_review_id:review,current_revision_hash:draft.hash,review_plan_hash:planHash,review_plan_json:JSON.stringify(plan),content,review_id:review,review_document:docId,decision:r.decision,review_revision:draft.hash,review_plan:planHash,review_created:r.created_at,evidence_json:evidence,reviewer_status:'active',reviewer_role:'reviewer',requester_status:'active',requester_role:'owner'};
}
test('only current explicit premium approval and exact contract may authorize private release',async()=>{
 const row=await fixture(),record=await validatePremium(row,{now});
 assert.equal(record.body_markdown,body);assert.equal(record.body_sha256,sha(Buffer.from(body)));
 assert.equal(record.kind,'research');assert.equal(record.staging_test,0);
 assert.doesNotMatch(record.reader_metadata_json,/PRIVATE REVIEW NOTES|Private check|Private evidence|releaseScope/);
 assert.equal(JSON.parse(record.reader_metadata_json).sources[0].pinpoint,'Section 1');
 for(const scope of ['restricted','public-release',undefined])await assert.rejects(()=>fixture(scope??'restricted').then(x=>validatePremium(x,{now})),/explicit premium/);
 await assert.rejects(()=>fixture('premium-release','public').then(x=>validatePremium(x,{now})),/private premium/);
 for(const patch of [{generation:3},{reviewer_status:'disabled'},{requester_role:'author'},{contract_sha256:'b'.repeat(64)},{reserved_target:'public'},{content:row.content+'changed'},{evidence_json:row.evidence_json.replace('Private check','altered')}])await assert.rejects(()=>validatePremium({...row,...patch},{now}));
 const staging=await fixture('premium-release','premium','premium-workflow-test','dba1a1c3-c767-4bc5-bee8-3420be785c76');
 await assert.rejects(()=>validatePremium(staging,{now}),/Reserved test/);
 assert.equal((await validatePremium(staging,{now,stagingTest:true})).staging_test,1);
 await assert.rejects(()=>validatePremium(row,{now,stagingTest:true}),/Reserved test/);
});
test('atomic premium catalogue and body insertion; collisions, withdrawal, no partial ingress',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  for(const name of ['0001_identity_and_editorial.sql','0005_member_workspace.sql','0017_member_premium_release_sync.sql'])db.exec(readFileSync(new URL('../studio/migrations/'+name,import.meta.url),'utf8'));
  const record=await validatePremium(await fixture(),{now});
  const sql=premiumInsertSQL(record);assert.ok(!sql.includes('PRIVATE-SYNTHETIC-MARKER'));
  assert.equal(existingPremium(record,[]),'new');
  db.exec(sql);
  const rows=()=>db.prepare("SELECT c.*,p.body_markdown,s.content_key AS managed_key,s.slug,s.title AS managed_title,s.kind AS managed_kind,s.contract_sha256,s.revision_sha256,s.body_sha256,s.reader_metadata_json,s.staging_test FROM member_content_catalog c JOIN member_premium_content p ON p.content_key=c.content_key JOIN member_premium_release_sync s ON s.content_key=c.content_key").all();
  assert.equal(existingPremium(record,rows()),'already-synced');
  assert.equal(rows()[0].public_path,null);assert.equal(rows()[0].access_level,'premium');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_premium_release_ingress').get().n,0);
  assert.throws(()=>db.exec(sql));assert.throws(()=>db.exec(premiumInsertSQL({...record,content_key:'another-key'})));
  assert.throws(()=>db.exec("UPDATE member_premium_release_sync SET title='Changed'"));
  assert.throws(()=>db.exec("DELETE FROM member_premium_release_sync"));
  db.exec("INSERT INTO member_content_catalog VALUES ('public-note','Public note','article','public','/research/other-slug/','published')");
  assert.throws(()=>db.exec(premiumInsertSQL({...record,content_key:'another-key',slug:'other-slug'})));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_premium_content').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_premium_release_ingress').get().n,0);
  db.exec("UPDATE member_content_catalog SET status='withdrawn' WHERE access_level='premium'");
  assert.throws(()=>existingPremium(record,rows()));
  assert.throws(()=>db.exec(sql));
  assert.throws(()=>premiumInsertSQL({...record,body_markdown:'a'.repeat(60000)}),/size limit/);
 }finally{db.close()}
});
