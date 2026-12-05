import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {git,ensure,verifyOrigin,bytes,sha,npmRun,checkCollision} from './public-release-bridge.mjs';
import {parseMediaPreparation,verifyLiveMedia,regenerateLiveMedia} from './media-release-preparation.mjs';
import {child,privateParent,makePackage,verifyPackage} from './media-release-package.mjs';
import {verifyPublicMedia} from './verify-public-media.mjs';
import {publicMediaGuard,releaseFiles,mediaBranch,checkMediaCommit} from './media-handoff-contract.mjs';

async function main(){
 const [manifestPath,packagePath,mode,confirmation,...extra]=process.argv.slice(2);
 ensure(manifestPath&&packagePath&&['--rehearse-private','--prepare-local'].includes(mode)&&/^[a-f0-9]{64}$/.test(confirmation??'')&&!extra.length,'Usage: npm run media:rehearse -- <manifest> <package directory> --rehearse-private OR --prepare-local <exact package SHA-256>');
 const root=resolve(git(process.cwd(),['rev-parse','--show-toplevel']));verifyOrigin(root);
 const raw=bytes(resolve(manifestPath)),m=parseMediaPreparation(raw);
 if(mode==='--prepare-local')publicMediaGuard(m);
 const dir=child(privateParent(root,'media-packages'),packagePath,m.releaseId);
 const checked=await verifyLiveMedia(root,raw),generated=await regenerateLiveMedia(root,checked),p=makePackage(raw,checked,generated);
 verifyPackage(dir,p);ensure(p.packageSha256===confirmation,'Exact package hash required');
 git(root,['fetch','origin','main']);const base=git(root,['rev-parse','origin/main']);
 const scratch=mkdtempSync(join(tmpdir(),'rr-media-rehearsal-')),work=join(scratch,'work');
 let attached=false;
 const env={...process.env,PUBLIC_RR_INDEXING:'false',PUBLIC_RR_SITE_URL:'',RR_TEST_BROWSER:'0'};
 for(const key of Object.keys(env))if(/CLOUDFLARE|^CF_|GITHUB_TOKEN|GH_TOKEN|RAZORPAY|AUTH0|MEMBER_CLIENT_SECRET/i.test(key))delete env[key];
 try{
  git(root,['worktree','add','--detach',work,base]);attached=true;
  checkCollision(work,checked.identity);
  await verifyPublicMedia(work);
  const media=join(work,'public/media');if(!existsSync(media))mkdirSync(media);
  const st=lstatSync(media);ensure(st.isDirectory()&&!st.isSymbolicLink(),'Invalid public media directory');
  for(const f of p.files){
   const dest=join(work,f.destination);
   ensure(!existsSync(dest),'Existing artifact collision: '+f.destination);
   writeFileSync(dest,f.data,{flag:'wx'});
  }
  npmRun('npm',['install','--no-audit','--no-fund','--package-lock=false'],work,{inherit:true,env});
  npmRun('npm',['run','build'],work,{inherit:true,env});
  await verifyPublicMedia(work,{built:true});
  ensure(existsSync(join(work,'dist',m.publicPath.slice(1),'index.html')),'Expected article route not generated');
  for(const f of p.files){
   ensure(readFileSync(join(work,f.destination)).equals(f.data),'Artifact changed during build: '+f.destination);
   if(f.destination.startsWith('public/media/'))ensure(readFileSync(join(work,'dist',f.destination.slice(7))).equals(f.data),'Built image bytes changed');
  }
  const changed=git(work,['ls-files','--others','--exclude-standard']).split(/\r?\n/).filter(Boolean).sort();
  ensure(JSON.stringify(changed)===JSON.stringify(p.files.map(f=>f.destination).sort())&&!git(work,['diff','--name-only','HEAD']),'Rehearsal must add exactly the three reviewed artifacts');
  await verifyLiveMedia(root,raw);verifyPackage(dir,p);
  git(root,['fetch','origin','main']);ensure(git(root,['rev-parse','origin/main'])===base,'Main changed during rehearsal; rerun');
  console.log('Private build rehearsal passed:',confirmation);
  console.log('Article route and both immutable media files verified; exact three-file change verified.');
  if(p.receipt.testOnly)console.log('Synthetic article remains prohibited from public transfer.');
  if(mode==='--prepare-local'){
   const files=releaseFiles(p,m),branch=mediaBranch(m,p),ref='refs/heads/'+branch;
   // Stage exactly reviewed bytes, independent of platform Git filters.
   for(const f of files){
    const blob=git(work,['hash-object','-w','--no-filters','--',f.destination]);
    ensure(blob===f.blob,'Git blob differs from reviewed bytes');
    git(work,['update-index','--add','--cacheinfo','100644,'+blob+','+f.destination]);
   }
   const tree=git(work,['write-tree']);
   const head=git(work,['commit-tree',tree,'-p',base,'-m','Prepare public media release: '+m.slug]);
   checkMediaCommit(work,head,base,files);
   await verifyLiveMedia(root,raw);verifyPackage(dir,p);
   git(root,['fetch','origin','main']);ensure(git(root,['rev-parse','origin/main'])===base,'Main changed during commit preparation');
   // Atomic local create only; never overwrite a branch.
   git(root,['update-ref',ref,head,'0'.repeat(40)]);
   console.log('Local media release branch:',branch,'commit:',head);
   console.log('No push, public deployment or database/storage writes performed.');
  }else console.log('No commit, branch, push, public deployment or database/storage writes performed.');
 }finally{
  if(attached){try{git(root,['worktree','remove','--force',work]);attached=false}catch{console.error('Private rehearsal cleanup failed:',work)}}
  if(!attached)rmSync(scratch,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error('Private media rehearsal failed:',e.message);process.exitCode=1});
