import {createHash} from 'node:crypto';
import {git,ensure,sha} from './public-release-bridge.mjs';
import {isTestSlug} from './media-release-package.mjs';
export const repository='MrLluminati/ruleandratio';
export const oid=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export const blobHash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
export function publicMediaGuard(manifest){
 ensure(typeof manifest?.slug==='string'&&manifest.slug.length<=80&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.slug)&&manifest.destination==='src/content/articles/'+manifest.slug+'.md'&&manifest.target==='public','Expected a valid public article identity');
 ensure(!isTestSlug(manifest.slug),'Synthetic test content: public transfer prohibited.');
}
export function releaseFiles(p,manifest){
 publicMediaGuard(manifest);
 ensure(p?.receipt?.testOnly===false&&p.files?.length===3&&p.receipt.artifacts?.length===3&&digest(p.packageSha256),'Expected a verified non-test media package');
 const paths=[manifest.destination,...['featured','thumbnail'].map((name,i)=>{
  const f=p.files[i+1];return 'public/media/'+name+'-'+sha(f.data)+'.webp';
 })];
 return p.files.map((f,i)=>{
  const a=p.receipt.artifacts[i];
  ensure(Buffer.isBuffer(f.data)&&f.destination===paths[i]&&a.destination===f.destination&&a.sha256===sha(f.data)&&a.bytes===f.data.length,'Unexpected package artifact binding');
  return {destination:f.destination,sha256:a.sha256,bytes:a.bytes,blob:blobHash(f.data)};
 });
}
export function mediaBranch(m,p){
 publicMediaGuard(m);ensure(digest(p.packageSha256),'Invalid package hash');
 return 'rr-media-release/'+m.slug+'-'+p.packageSha256.slice(0,16);
}
export function verifyMediaCommit({base,head,parents,diff,tree,files}){
 ensure(oid(base)&&oid(head)&&base!==head&&parents===head+' '+base,'Media release must be exactly one commit on the expected base');
 const expected=files.map(f=>'A\t'+f.destination).sort();
 ensure(files.length===3&&new Set(files.map(f=>f.destination)).size===3&&JSON.stringify(diff.split(/\r?\n/).filter(Boolean).sort())===JSON.stringify(expected),'Media release must add exactly the three reviewed files');
 const entries=files.map(f=>{ensure(oid(f.blob),'Invalid expected blob hash');return '100644 blob '+f.blob+'\t'+f.destination}).sort();
 ensure(JSON.stringify(tree.split(/\r?\n/).filter(Boolean).sort())===JSON.stringify(entries),'Media release tree does not contain the exact reviewed regular files');
}
export function checkMediaCommit(root,head,base,files){
 verifyMediaCommit({base,head,parents:git(root,['rev-list','--parents','-n','1',head]),diff:git(root,['diff','--name-status','--no-renames',base,head,'--']),tree:git(root,['ls-tree',head,'--',...files.map(f=>f.destination)]),files});
}
export function verifyMediaPR(pr,{base,head,branch,number,draftAllowed=false,merged=false}){
 ensure(pr&&Number.isSafeInteger(pr.number)&&pr.number>0&&(!number||pr.number===number)&&pr.base?.repo?.full_name===repository&&pr.base.ref==='main'&&pr.head?.repo?.full_name===repository&&pr.head.ref===branch&&pr.head.sha===head&&pr.changed_files===3,'Media PR identity, head or file count differs');
 if(merged){
  ensure(pr.state==='closed'&&pr.merged===true&&pr.draft===false&&pr.merged_at&&oid(pr.merge_commit_sha),'Expected merged media release PR');
 }else{
  ensure(pr.state==='open'&&pr.merged===false&&pr.base.sha===base,'Media PR base or state differs');
  if(!draftAllowed)ensure(pr.draft===false&&pr.mergeable===true&&pr.mergeable_state==='clean','Media PR must be ready, mergeable and clean');
 }
 return pr.number;
}
export function checkPublicImageResponse(body,headers,artifact){
 ensure(headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='image/webp','Unexpected public image content type');
 ensure(body.length===artifact.bytes&&sha(body)===artifact.sha256,'Served image bytes differ from approved derivative');
 const cache=new Set((headers.get('cache-control')??'').toLowerCase().split(',').map(s=>s.trim()));
 ensure(['public','max-age=31536000','immutable','no-transform'].every(s=>cache.has(s))&&!cache.has('private')&&!cache.has('no-store')&&!cache.has('no-cache'),'Expected immutable public image cache policy');
 ensure(headers.get('x-content-type-options')?.toLowerCase()==='nosniff','Missing public image nosniff header');
 return {sha256:artifact.sha256,bytes:artifact.bytes,cacheControl:headers.get('cache-control')};
}
