import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inlinePreparationIdentity,inlinePreparationContract,releaseIdentity,mediaPreparationIdentity} from '../studio/release-contract.mjs';
const id='12345678-1234-4234-8234-123456789abc',other='87654321-1234-4234-8234-123456789abc',hash='a'.repeat(64),plan='b'.repeat(64),evHash='c'.repeat(64),now=1790000000;
function fixture(){
 const ref={id,sha256:hash,version:1},asset={...ref,mime:'image/png',bytes:100,width:80,height:40,title:'Private title',alt_text:'Reviewed alt',caption:'Caption',credit:'Credit',rights_note:'Rights'};
 const marker='[[rr-inline-image:'+id+':1]]';
 const draft={hash,data:{slug:'ordinary-article',type:'education',inlineMedia:[ref]},body:'First paragraph.\n\n'+marker+'\n\nSecond paragraph.\n\n'+marker+'\n',sources:[{kind:'primary',key:hash,pinpoint:'Section 1'}]};
 const document={id:other,kind:'article',status:'approved',current_review_id:'review-id',current_revision_hash:hash,review_plan_hash:plan,generation:2};
 const review={id:'review-id',document_id:other,revision_hash:hash,review_plan_hash:plan,decision:'approved',created_at:now};
 const proof={...ref,mime:asset.mime,bytes:asset.bytes,width:asset.width,height:asset.height,title:asset.title,alt:asset.alt_text,caption:asset.caption,credit:asset.credit,rights:asset.rights_note,note:'Reviewed exact placement'};
 const evidence={releaseScope:'public-release',inlineMedia:[{...proof,occurrence:1},{...proof,occurrence:2}]};
 return {releaseId:'release-id',identity:inlinePreparationIdentity(document,draft),document,draft,review,evidence,evidenceHash:evHash,assets:[asset],actorId:'owner-id',now};
}
test('private inline contract binds each repeated placement to exact immutable reviewed metadata',()=>{
 const f=fixture(),c=inlinePreparationContract(f);
 assert.equal(c.schema,'rr.inline-media-preparation.v1');assert.equal(c.state,'private-preparation-only');assert.equal(c.target,'public');assert.equal(c.placements.length,2);assert.equal(c.placements[1].occurrence,2);assert.deepEqual(c.placements[0].image,c.placements[1].image);assert.equal(c.featured,null);assert.equal(c.reviewEvidenceSha256,evHash);
 assert.throws(()=>releaseIdentity(f.document,f.draft,'public'),/Inline image release is disabled/);
 assert.throws(()=>mediaPreparationIdentity(f.document,f.draft),/Inline image release is disabled/);
});
test('optional featured image may reuse exact inline registry version without duplicate assets',()=>{
 const f=fixture();f.draft.data.featuredMedia={...f.draft.data.inlineMedia[0]};f.evidence.featuredMedia={...f.draft.data.featuredMedia,note:'Reviewed hero'};
 const c=inlinePreparationContract(f);assert.deepEqual(c.featured,c.placements[0].image);
 f.evidence.featuredMedia.note='';assert.throws(()=>inlinePreparationContract(f),/featured image evidence/);
});
test('rejects restricted or premium approval, stale revision, malformed bindings and synthetic slugs',()=>{
 for(const scope of ['restricted','premium-release']){const f=fixture();f.evidence.releaseScope=scope;assert.throws(()=>inlinePreparationContract(f),/Explicit public approval/)}
 {const f=fixture();f.document.current_revision_hash='d'.repeat(64);assert.throws(()=>inlinePreparationContract(f),/approval binding/)}
 {const f=fixture();delete f.draft.data.inlineMedia;assert.throws(()=>inlinePreparationContract(f),/revision-bound/)}
 for(const slug of ['image-test-2','rr-test-example','testing-image-upload','editorial-workflow-test','premium-workflow-test']){const f=fixture();f.draft.data.slug=slug;assert.throws(()=>inlinePreparationIdentity(f.document,f.draft),/non-synthetic/)}
});
test('rejects missing, reordered or changed placement evidence and extra or changed registry assets',()=>{
 for(const mutate of [f=>f.evidence.inlineMedia.pop(),f=>f.evidence.inlineMedia.reverse(),f=>f.evidence.inlineMedia[1].credit='changed',f=>f.evidence.inlineMedia[0].note='',f=>f.assets[0].alt_text='changed',f=>f.assets[0].sha256='d'.repeat(64),f=>f.assets.push({...f.assets[0]}),f=>f.assets.push({...f.assets[0],id:other})]){
  const f=fixture();mutate(f);assert.throws(()=>inlinePreparationContract(f));
 }
});
