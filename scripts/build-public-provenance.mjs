import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,rmSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {parseDocument} from 'yaml';
const sha=b=>createHash('sha256').update(b).digest('hex');
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
const sections={news:'news',judgment:'judgments',legislation:'bare-acts',procedure:'procedures',research:'research',education:'education',institution:'institutions'};
export const proofPath='/rr-public-provenance.json';
export function publicationRoute(data,statute){
 if(data?.draft!==false)return null;
 ensure(typeof data.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug),'Invalid published slug');
 ensure(!['editorial-workflow-test','premium-workflow-test','testing-image-upload','image-test-2'].includes(data.slug)&&!data.slug.startsWith('rr-test-'),'Staging content in production build');
 const section=statute?'bare-acts/acts':Object.hasOwn(sections,data.type)?sections[data.type]:null;
 ensure(section&&!(section==='news'&&data.slug==='digests'),'Invalid publication route');
 return '/'+section+'/'+data.slug+'/';
}
export function buildProof({commit,files,read,html}){
 ensure(/^[a-f0-9]{40}$/.test(commit),'Invalid build commit');
 const publications={};
 for(const file of files.sort()){
  const statute=/^src\/content\/statutes\/(?:[^/]+\/)*[^/]+\.json$/.test(file);
  if(!statute&&!/^src\/content\/articles\/(?:[^/]+\/)*[^/]+\.md$/.test(file))continue;
  const raw=read(file);
  let data;
  if(statute)data=JSON.parse(raw.toString('utf8'));
  else{
   const match=raw.toString('utf8').match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
   ensure(match,'Missing article metadata');
   const doc=parseDocument(match[1],{uniqueKeys:true});ensure(!doc.errors.length,'Invalid article metadata');
   data=doc.toJS({maxAliasCount:20});
  }
  const route=publicationRoute(data,statute);
  if(!route)continue;
  ensure(!Object.hasOwn(publications,route),'Duplicate publication route');
  publications[route]={artifactSha256:sha(raw),htmlSha256:sha(html(route))};
 }
 return {schema:'rr.public-build.v1',commit,branch:'main',homepageSha256:sha(html('/')),publications};
}
function main(){
 const output=join('dist',proofPath.slice(1));
 rmSync(output,{force:true});
 if(process.env.CF_PAGES!=='1'||process.env.CF_PAGES_BRANCH!=='main')return;
 const git=(...args)=>{const r=spawnSync('git',args,{encoding:null,maxBuffer:32*1024*1024});ensure(!r.error&&r.status===0,'Git build provenance check failed');return r.stdout};
 const commit=process.env.CF_PAGES_COMMIT_SHA;
 ensure(typeof commit==='string'&&/^[a-f0-9]{40}$/.test(commit)&&git('rev-parse','HEAD').toString().trim()===commit,'Pages build commit mismatch');
 ensure(!git('status','--porcelain','--untracked-files=all','--','src/content/articles','src/content/statutes').toString().trim(),'Uncommitted content in Pages build');
 const files=git('ls-files','-z','--','src/content/articles','src/content/statutes').toString().split('\0').filter(Boolean);
 const read=file=>{ensure(lstatSync(file).isFile(),'Unexpected content file type');const raw=readFileSync(file);ensure(raw.equals(git('show',commit+':'+file)),'Build source differs from committed bytes');return raw};
 const html=route=>{const p=join('dist',route.slice(1),'index.html');ensure(existsSync(p)&&lstatSync(p).isFile(),'Missing published route output');return readFileSync(p)};
 const proof=buildProof({commit,files,read,html});
 writeFileSync(output,JSON.stringify(proof)+'\n',{flag:'wx'});
 console.log('Production build provenance emitted for '+Object.keys(proof.publications).length+' public routes');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
