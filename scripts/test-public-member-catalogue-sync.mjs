import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {sha,parseLocalConfig} from './public-release-bridge.mjs';
import {memberConfig,receiptBinding,catalogueRecord,insertSQL,existingState} from './public-member-catalogue-sync.mjs';
const doc='11111111-1111-1111-1111-111111111111',id='22222222-2222-2222-2222-222222222222',deployment={id:'33333333-3333-3333-3333-333333333333'},commit='a'.repeat(40),artifact='b'.repeat(64),html='c'.repeat(64),proof='d'.repeat(64);
const m={documentId:doc,releaseId:id,contentKey:'rr-'+doc,title:'Reviewed legal note',slug:'reviewed-note',kind:'article',target:'public',publicPath:'/education/reviewed-note/',artifactSha256:artifact,preparedAt:1700000000};
const manifest=Buffer.from(JSON.stringify(m)),r={schema:'rr.public-deployment-receipt.v1',state:'observed-deployed',releaseId:id,contractSha256:sha(manifest),artifactSha256:artifact,publicPath:m.publicPath,project:'ruleandratio',mergeCommit:commit,deployment,htmlSha256:html,proofSha256:proof,observedAt:'2023-11-15T00:00:00Z'};
const raw=JSON.stringify(r),receipt={receipt_json:raw,receipt_sha256:sha(Buffer.from(raw)),release_id:id,deployment_id:deployment.id,merge_commit:commit,observed_at:Math.floor(Date.parse(r.observedAt)/1000)};
const record=catalogueRecord(m,receipt.receipt_sha256,deployment,commit,{htmlSha256:html,proofSha256:proof},receipt.observed_at);
test('receipt must be bound to exact release and validated current public metadata',()=>{
 assert.deepEqual(receiptBinding(m,manifest,receipt),r);
 for(const patch of [{receipt_sha256:'0'.repeat(64)},{release_id:doc},{merge_commit:'0'.repeat(40)},{deployment_id:doc},{observed_at:0}])assert.throws(()=>receiptBinding(m,manifest,{...receipt,...patch}));
 assert.throws(()=>receiptBinding({...m,artifactSha256:proof},manifest,receipt));
 for(const patch of [{target:'premium'},{slug:'rr-test-example'},{slug:'editorial-workflow-test'},{publicPath:'//evil.example/'},{contentKey:'other'},{title:'x'.repeat(301)}])assert.throws(()=>catalogueRecord({...m,...patch},receipt.receipt_sha256,deployment,commit,{htmlSha256:html,proofSha256:proof},receipt.observed_at));
 assert.deepEqual(Object.keys(record).sort(),['content_key','title','kind','public_path','artifact_sha256','deployment_commit','deployment_id','html_sha256','proof_sha256','staff_receipt_sha256','observed_at'].sort());
});
test('member database target is pinned, not staff or arbitrary production',()=>{
 const config={name:'rr-members-staging',vars:{APP_MODE:'member',APP_ORIGIN:'https://account-staging.ruleandratio.in',PUBLIC_SITE_ORIGIN:'https://ruleandratio.in'},d1_databases:[{binding:'DB',database_name:'rr-members-staging',database_id:'76ee8d45-b917-4b2b-81ac-acceb7c1b1b1'}]};
 assert.doesNotThrow(()=>memberConfig(config));
 assert.throws(()=>memberConfig({...config,name:'rr-staff-staging'}));
 assert.throws(()=>memberConfig({...config,d1_databases:[{...config.d1_databases[0],database_id:doc}]}));
});
test('atomic initial insertion preserves bookmarks, collections and premium bodies; duplicates fail closed',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  for(const f of ['0001_identity_and_editorial.sql','0005_member_workspace.sql','0016_member_public_catalogue_sync.sql'])db.exec(readFileSync(new URL('../studio/migrations/'+f,import.meta.url),'utf8'));
  db.exec("INSERT INTO member_profiles(id,issuer,subject,created_at) VALUES ('member','issuer','member',1); INSERT INTO member_content_catalog VALUES ('private-note','Private note','research','premium',NULL,'published'); INSERT INTO member_premium_content VALUES ('private-note','SECRET'); INSERT INTO member_collections VALUES ('folder','member','Research',1)");
  assert.equal(existingState(record,[]),'new');
  assert.equal(db.prepare(insertSQL(record)).get().content_key,record.content_key);
  const current=()=>db.prepare("SELECT c.*,s.content_key AS managed_key,s.public_path AS managed_path,s.title AS managed_title,s.kind AS managed_kind,s.artifact_sha256,EXISTS(SELECT 1 FROM member_premium_content p WHERE p.content_key=c.content_key) AS has_premium FROM member_content_catalog c LEFT JOIN member_public_catalogue_sync s ON s.content_key=c.content_key WHERE c.content_key=?").get(record.content_key);
  assert.equal(existingState(record,[current()]),'already-synced');
  assert.equal(current().access_level,'public');
  assert.equal(current().status,'published');
  db.prepare('INSERT INTO member_bookmarks VALUES (?,?,?)').run('member',record.content_key,1);
  db.prepare('INSERT INTO member_collection_items VALUES (?,?,?,?)').run('folder','member',record.content_key,1);
  for(const patch of [{},{content_key:'another-key'},{content_key:'private-note',public_path:'/education/other/'},{public_path:'/education/different/'}])assert.throws(()=>db.prepare(insertSQL({...record,...patch})).get());
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_content_catalog').get().n,2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_bookmarks').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM member_collection_items').get().n,1);
  assert.equal(db.prepare("SELECT body_markdown FROM member_premium_content WHERE content_key='private-note'").get().body_markdown,'SECRET');
  assert.throws(()=>db.exec("UPDATE member_public_catalogue_sync SET title='Changed'"));
  assert.throws(()=>db.exec("DELETE FROM member_public_catalogue_sync"));
  db.prepare("UPDATE member_content_catalog SET status='withdrawn' WHERE content_key=?").run(record.content_key);
  assert.throws(()=>existingState(record,[current()]));
  assert.throws(()=>db.prepare(insertSQL(record)).get());
  assert.throws(()=>existingState(record,[{...current(),status:'published',managed_key:null}]));
 }finally{db.close()}
});

test('Windows UTF-8 BOM in local configuration is accepted without relaxing database identity checks',()=>{
 const config={name:'rr-members-staging',vars:{APP_MODE:'member',APP_ORIGIN:'https://account-staging.ruleandratio.in',PUBLIC_SITE_ORIGIN:'https://ruleandratio.in'},d1_databases:[{binding:'DB',database_name:'rr-members-staging',database_id:'76ee8d45-b917-4b2b-81ac-acceb7c1b1b1'}]};
 const raw=JSON.stringify(config);
 assert.deepEqual(parseLocalConfig('\uFEFF'+raw),config);
 assert.deepEqual(parseLocalConfig(raw),config);
 assert.doesNotThrow(()=>memberConfig(parseLocalConfig('\uFEFF'+raw)));
 assert.throws(()=>memberConfig(parseLocalConfig('\uFEFF'+JSON.stringify({...config,name:'wrong'}))));
 assert.throws(()=>parseLocalConfig('\uFEFF{bad json}'));
});
