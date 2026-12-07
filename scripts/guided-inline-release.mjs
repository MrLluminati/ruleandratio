import {resolve,join,dirname,relative,isAbsolute,sep} from 'node:path';
import {lstatSync,realpathSync,readdirSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {pathToFileURL} from 'node:url';
import {git,ensure,verifyOrigin,bytes} from './public-release-bridge.mjs';
import {parseInlinePreparation} from './inline-media-preparation.mjs';
import {preparePrivateInlinePackage,regenerateInlinePackage} from './inline-media-package.mjs';
import {privateParent,child,verifyPackage} from './media-release-package.mjs';
import {publicMediaGuard} from './media-handoff-contract.mjs';
import {privateReceiptPath} from './public-release-provenance.mjs';

const hash=/^[a-f0-9]{64}$/;
const positive=s=>typeof s==='string'&&/^[1-9][0-9]{0,9}$/.test(s);
const ciNumber=s=>typeof s==='string'&&/^[1-9][0-9]*$/.test(s)&&Number.isSafeInteger(Number(s));
const receiptKeys=['RR_PAGES_READ_TOKEN','RR_D1_WRITE_TOKEN'];
export function stageEnvironment(base,credentials,stage,record=false){
 const env={...base};
 for(const k of receiptKeys)delete env[k];
 if(stage==='verify'){
  ensure(typeof credentials.RR_PAGES_READ_TOKEN==='string'&&credentials.RR_PAGES_READ_TOKEN.length>0,'Configure RR_PAGES_READ_TOKEN locally before production verification');
  env.RR_PAGES_READ_TOKEN=credentials.RR_PAGES_READ_TOKEN;
  if(record){
   const token=credentials.RR_D1_WRITE_TOKEN;
   ensure(typeof token==='string'&&token.length>=20&&token.trim()===token&&!/\s/.test(token),'Configure RR_D1_WRITE_TOKEN locally before receipt registration');
   env.RR_D1_WRITE_TOKEN=token;
  }
 }
 return env;
}
export function enteredPath(value){
 let s=value.trim();
 if(s.length>=2&&((s.startsWith('"')&&s.endsWith('"'))||(s.startsWith("'")&&s.endsWith("'"))))s=s.slice(1,-1);
 ensure(s&&!/[\x00-\x1f\x7f]/.test(s),'Enter a literal filesystem path');
 return resolve(s);
}
export function externalManifest(root,input){
 const path=enteredPath(input),st=lstatSync(path);
 ensure(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1,'Expected a regular private manifest file');
 const full=realpathSync(path),rel=relative(realpathSync(root),full);
 ensure(rel.startsWith('..'+sep)||isAbsolute(rel),'Keep the private manifest outside the repository');
 return full;
}
export function packageChoices(root,manifest){
 const parent=privateParent(root,'inline-media-packages'),prefix=manifest.releaseId+'-';
 return readdirSync(parent,{withFileTypes:true})
  .filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&e.name.startsWith(prefix)&&/^[a-zA-Z0-9_-]{1,64}$/.test(e.name.slice(prefix.length)))
  .map(e=>join(parent,e.name)).sort();
}
const stages={
 '1':'Create private package and rehearse locally',
 '2':'Resume existing private package and rehearse locally',
 '3':'Authorize public branch and draft PR',
 '4':'Check ready PR before separate squash merge',
 '5':'Verify merged production deployment and optionally register receipt',
 '0':'Exit'
};
const describe=(log,manifest,p)=>{
 ensure(hash.test(p.packageSha256)&&Array.isArray(p.artifacts)&&p.artifacts.length>=2&&p.artifacts.length<=11,'Expected verified package inventory');
 log('Article: '+manifest.slug);
 log('Release: '+manifest.releaseId);
 log('Private package: '+p.directory);
 log('Package SHA-256: '+p.packageSha256);
 for(const a of p.artifacts)log(a.destination+' · '+a.bytes+' bytes · SHA-256 '+a.sha256);
};
export async function guide({ask,log,loadManifest,prepare,existing,execute,receiptTarget}){
 log('Rule & Ratio — guided inline publication (one stage per run)');
 for(const [key,label] of Object.entries(stages).sort((a,b)=>a[0]==='0'?1:b[0]==='0'?-1:Number(a[0])-Number(b[0])))log(key+'. '+label);
 const choice=(await ask('Select a stage: ')).trim();
 ensure(Object.hasOwn(stages,choice),'Unknown stage');
 if(choice==='0')return {stage:'exit'};
 const {path,manifest,raw}=await loadManifest(await ask('Path to downloaded private inline manifest: '));
 const p=choice==='1'?await prepare(raw):await existing(manifest,raw);
 describe(log,manifest,p);
 const args=[path,p.directory],confirmation=p.packageSha256;
 if(choice==='1'||choice==='2'){
  log('Inspect article.md, WebP files and package.json before authorizing private local branch preparation. No public transfer.');
  if((await ask('Type PREPARE LOCAL to run the private rehearsal: ')).trim()!=='PREPARE LOCAL'){log('Stopped. Private package retained; no local release branch requested.');return {stage:'cancelled'}}
  await execute('rehearse',[...args,'--prepare-local',confirmation]);
  log('Local branch prepared. Run the guide again and select stage 3 only when ready for public disclosure.');
  return {stage:'rehearse'};
 }
 if(choice==='3'){
  log('WARNING: this action can irreversibly disclose the reviewed article and images in a public Git branch, draft PR and preview deployment.');
  log('Confirm the exact displayed package hash and inventory before proceeding. This does not merge.');
  if((await ask('Type AUTHORIZE PUBLIC PUSH to continue: ')).trim()!=='AUTHORIZE PUBLIC PUSH'){log('Stopped. No public push requested.');return {stage:'cancelled'}}
  await execute('handoff',[...args,'--open-pr',confirmation,'--authorize-public-push']);
  log('Open the reported draft PR in GitHub and mark it ready only after your review. Run stage 4 after CI passes.');
  return {stage:'open-pr'};
 }
 const pr=(await ask('Exact GitHub PR number: ')).trim();
 ensure(positive(pr),'Invalid PR number');
 if(choice==='4'){
  await execute('handoff',[...args,'--check-merge',confirmation,pr]);
  log('No merge requested. Administrator must separately authorize squash merge on unchanged base/head.');
  return {stage:'check-merge'};
 }
 log('Production verification observes the public deployment; recording additionally writes an append-only staff receipt.');
 const intent=(await ask('Type VERIFY or VERIFY AND RECORD (anything else cancels): ')).trim();
 if(!['VERIFY','VERIFY AND RECORD'].includes(intent)){log('Stopped. No production verification or receipt write requested.');return {stage:'cancelled'}}
 const record=intent==='VERIFY AND RECORD';
 const receipt=await receiptTarget(path,manifest,record,ask);
 const verifyArgs=[...args,'--verify-deployment',confirmation,pr,'ruleandratio',receipt];
 const historic=(await ask('Use previously verified historical CI identifiers? Type yes or press Enter for normal verification: ')).trim();
 ensure(historic===''||historic==='yes','Invalid historical CI selection');
 if(historic==='yes'){
  const run=(await ask('Previously verified Build run ID: ')).trim(),attempt=(await ask('Previously verified run attempt: ')).trim(),check=(await ask('Previously verified Cloudflare check ID: ')).trim();
  ensure([run,attempt,check].every(ciNumber),'Invalid historical CI identifiers');
  verifyArgs.push('--historical-ci',run,attempt,check);
 }
 if(record)verifyArgs.push('--record');
 await execute('verify',verifyArgs,{record});
 log(record?'Verification and receipt registration completed. Confirm the Studio delivery badge and History tab.':'Production observation completed; no staff receipt registration requested.');
 return {stage:'verify',record};
}

async function askTerminal(question){
 const rl=createInterface({input:stdin,output:stdout,terminal:true});
 const abort=new AbortController();
 rl.on('SIGINT',()=>abort.abort());
 try{return await rl.question(question,{signal:abort.signal})}finally{rl.close()}
}
async function main(){
 ensure(process.argv.length===2,'Run npm run media:publish without additional arguments');
 ensure(stdin.isTTY&&stdout.isTTY,'Run the guide in an interactive terminal; redirected input is not accepted');
 const root=resolve(git(process.cwd(),['rev-parse','--show-toplevel']));verifyOrigin(root);
 // Keep receipt credentials out of unrelated package/rehearsal subprocesses.
 const credentials=Object.fromEntries(receiptKeys.map(k=>[k,process.env[k]]));
 for(const k of receiptKeys)delete process.env[k];
 const execute=async(stage,args,{record=false}={})=>{
  const file=stage==='rehearse'?'inline-media-release-rehearsal.mjs':'inline-media-release-handoff.mjs';
  const env=stageEnvironment(process.env,credentials,stage,record);
  const result=spawnSync(process.execPath,[join(root,'scripts',file),...args],{cwd:root,env,shell:false,stdio:'inherit'});
  ensure(!result.error&&result.status===0,'Release stage failed; review the preceding output. No subsequent stage was requested.');
 };
 await guide({
  ask:askTerminal,log:console.log,
  loadManifest:async input=>{
   const path=externalManifest(root,input),raw=bytes(path),manifest=parseInlinePreparation(raw);publicMediaGuard(manifest);
   return {path,manifest,raw};
  },
  prepare:async raw=>preparePrivateInlinePackage(root,raw),
  existing:async(manifest,raw)=>{
   const choices=packageChoices(root,manifest);
   ensure(choices.length>0,'No private package for this release. Use stage 1 first.');
   ensure(choices.length<=100,'Too many private package directories; use the original CLI for explicit selection');
   let picked=choices[0];
   if(choices.length>1){
    for(const [i,path] of choices.entries())console.log((i+1)+'. '+path);
    const selected=(await askTerminal('Select the exact existing package: ')).trim();
    ensure(positive(selected)&&Number(selected)<=choices.length,'Invalid package selection');
    picked=choices[Number(selected)-1];
   }
   const directory=child(privateParent(root,'inline-media-packages'),picked,manifest.releaseId);
   const p=await regenerateInlinePackage(root,raw);verifyPackage(directory,p);
   return {directory,packageSha256:p.packageSha256,artifacts:p.receipt.artifacts};
  },
  execute,
  receiptTarget:async(path,manifest,record,ask)=>{
   const suggested=join(dirname(path),'rr-inline-'+(record?'registered-':'observed-')+manifest.releaseId+'-'+Date.now()+'.json');
   console.log('Suggested private receipt: '+suggested);
   const input=(await ask('Press Enter to use that path or enter another private JSON path: ')).trim();
   const target=privateReceiptPath(root,input?enteredPath(input):suggested);
   ensure(!existsSync(target),'Private deployment receipt already exists; choose a new path');
   return target;
  }
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Guided publication stopped:',e.name==='AbortError'?'Cancelled':e.message);console.error('If public transfer was previously accepted, its contents may already be public. No automatic merge is performed.');process.exitCode=1});
