import {git,ensure,sha} from './public-release-bridge.mjs';
import {repository,oid,blobHash,publicMediaGuard} from './media-handoff-contract.mjs';
import {parsePublicArticle,imageReferences,inlineArticlePath} from './verify-public-media.mjs';
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const mediaPath=/^public\/media\/(?:featured|thumbnail)-[a-f0-9]{64}\.webp$/;
export function inlineReleaseFiles(p,m){
 publicMediaGuard(m);
 ensure(m.schema==='rr.inline-media-preparation.v1'&&p?.receipt?.schema==='rr.inline-media-release-package.v1'&&p.receipt.state==='private-not-authorized-for-transfer'&&p.receipt.testOnly===false&&p.receipt.releaseId===m.releaseId&&p.receipt.revisionSha256===m.revisionSha256&&p.receipt.reviewId===m.reviewId&&Buffer.isBuffer(p.receiptBytes)&&p.receiptBytes.equals(Buffer.from(JSON.stringify(p.receipt,null,2)+'\n'))&&digest(p.packageSha256)&&sha(p.receiptBytes)===p.packageSha256,'Expected regenerated non-test inline package');
 ensure(Array.isArray(p.files)&&p.files.length>=2&&p.files.length<=11&&p.receipt.artifacts?.length===p.files.length&&p.files[0].destination===m.destination&&Buffer.isBuffer(p.files[0].data),'Invalid inline package inventory');
 const d=parsePublicArticle(p.files[0].data.toString('utf8'));
 ensure(d.slug===m.slug&&inlineArticlePath(d)===m.publicPath&&Array.isArray(d.inlineImages)&&d.inlineImages.length===m.placements.length,'Inline article identity differs');
 const expected=[...new Set(imageReferences(d).map(v=>'public/media/'+v.name))].sort();
 ensure(expected.length===p.files.length-1&&JSON.stringify(expected)===JSON.stringify(p.files.slice(1).map(f=>f.destination).sort()),'Inline package must contain exactly referenced derivatives');
 return p.files.map((f,i)=>{
  const a=p.receipt.artifacts[i];
  ensure(Buffer.isBuffer(f.data)&&f.data.length>0&&a.name===f.name&&a.destination===f.destination&&a.sha256===sha(f.data)&&a.bytes===f.data.length,'Unexpected inline package artifact binding');
  ensure(i===0?f.name==='article.md':mediaPath.test(f.destination)&&f.destination==='public/media/'+f.name&&f.name.endsWith('-'+a.sha256+'.webp'),'Invalid content-addressed artifact path');
  return {destination:f.destination,sha256:a.sha256,bytes:a.bytes,blob:blobHash(f.data)};
 });
}
export function inlineBranch(m,p){
 publicMediaGuard(m);ensure(digest(p.packageSha256),'Invalid package hash');
 return 'rr-inline-media-release/'+m.slug+'-'+p.packageSha256.slice(0,16);
}
const lines=s=>s.split(/\r?\n/).filter(Boolean).sort();
const treeLine=f=>'100644 blob '+f.blob+'\t'+f.destination;
// A reviewed article must be newly added. A referenced derivative may already
// exist on main only when its Git blob is byte-for-byte identical.
export function inlineAdditions(files,baseTree){
 ensure(Array.isArray(files)&&files.length>=2&&files.length<=11&&new Set(files.map(f=>f.destination)).size===files.length&&/^src\/content\/articles\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(files[0].destination)&&files.slice(1).every(f=>mediaPath.test(f.destination))&&files.every(f=>oid(f.blob)),'Invalid inline artifact inventory');
 const existing=lines(baseTree);
 ensure(existing.every(line=>files.slice(1).some(f=>treeLine(f)===line))&&new Set(existing).size===existing.length,'Existing article or conflicting derivative in base');
 return files.filter(f=>!existing.includes(treeLine(f)));
}
export function verifyInlineCommit({base,head,parents,diff,tree,baseTree,files}){
 ensure(oid(base)&&oid(head)&&base!==head&&parents===head+' '+base,'Inline release must be one commit on the expected base');
 const added=inlineAdditions(files,baseTree);
 ensure(JSON.stringify(lines(diff))===JSON.stringify(added.map(f=>'A\t'+f.destination).sort()),'Inline release diff must add exactly the reviewed missing files');
 ensure(JSON.stringify(lines(tree))===JSON.stringify(files.map(treeLine).sort()),'Inline release tree differs from exact reviewed blobs');
 return added;
}
export function inlineChanges(root,base,files){
 ensure(oid(base),'Invalid base commit');
 return inlineAdditions(files,git(root,['ls-tree',base,'--',...files.map(f=>f.destination)]));
}
export function checkInlineCommit(root,head,base,files){
 const paths=files.map(f=>f.destination);
 return verifyInlineCommit({base,head,parents:git(root,['rev-list','--parents','-n','1',head]),diff:git(root,['diff','--name-status','--no-renames',base,head,'--']),tree:git(root,['ls-tree',head,'--',...paths]),baseTree:git(root,['ls-tree',base,'--',...paths]),files});
}
export function verifyInlinePR(pr,{base,head,branch,number,addedCount,draftAllowed=false,merged=false}){
 ensure(Number.isSafeInteger(addedCount)&&addedCount>=1&&addedCount<=11&&pr&&Number.isSafeInteger(pr.number)&&pr.number>0&&(!number||pr.number===number)&&pr.base?.repo?.full_name===repository&&pr.base.ref==='main'&&pr.head?.repo?.full_name===repository&&pr.head.ref===branch&&pr.head.sha===head&&pr.changed_files===addedCount,'Inline PR identity, head or file count differs');
 if(merged)ensure(pr.state==='closed'&&pr.merged===true&&pr.draft===false&&pr.merged_at&&oid(pr.merge_commit_sha),'Expected merged inline release PR');
 else{
  ensure(pr.state==='open'&&pr.merged===false&&pr.base.sha===base,'Inline PR base or state differs');
  if(!draftAllowed)ensure(pr.draft===false&&pr.mergeable===true&&pr.mergeable_state==='clean','Inline PR must be ready, mergeable and clean');
 }
 return pr.number;
}
export function verifyCloudflareCheck(checks,head){
 const matches=checks.filter(c=>c.name==='Cloudflare Pages'&&c.head_sha===head&&c.app?.slug==='cloudflare-workers-and-pages').sort((a,b)=>b.id-a.id);
 const latest=matches[0];
 ensure(latest&&Number.isSafeInteger(latest.id)&&latest.status==='completed'&&latest.conclusion==='success','Latest exact Cloudflare Pages check has not passed');
 return latest.id;
}

 // Only for an already verified merged PR: GitHub may remove the PR association
 // from a historical run. Require the administrator's previously observed exact
 // run/attempt/check IDs; never infer success from a different or newer run.
export function historicalInlineCI(runs,{head,branch,number,pr,expected}){
 ensure(Array.isArray(runs)&&pr?.state==='closed'&&pr.merged===true&&pr.number===number&&pr.head?.sha===head&&pr.head?.ref===branch&&pr.head?.repo?.full_name===repository&&pr.base?.ref==='main'&&pr.base?.repo?.full_name===repository&&pr.merged_at,'Historical CI requires the exact merged PR');
 ensure(expected&&[expected.run,expected.attempt,expected.cloudflareCheck].every(n=>Number.isSafeInteger(n)&&n>0),'Explicit previously verified CI identifiers required');
 const exact=runs.filter(r=>r.head_sha===head&&r.head_branch===branch&&r.event==='pull_request').sort((a,b)=>b.id-a.id);
 const latest=exact[0];
 ensure(latest&&latest.id===expected.run&&latest.run_attempt===expected.attempt&&latest.status==='completed'&&latest.conclusion==='success','Historical CI run/attempt differs or has not passed');
 ensure(Array.isArray(latest.pull_requests)&&(latest.pull_requests.length===0||latest.pull_requests.some(p=>p.number===number)),'Historical CI has a conflicting PR association');
 return {latest,association:latest.pull_requests.length?'github-pr-associated':'administrator-confirmed-premerge-run'};
}
