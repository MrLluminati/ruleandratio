import {lstatSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {git,ensure,staffD1,npmRun,parseLocalConfig,verifyOrigin} from './public-release-bridge.mjs';
import {createDerivatives} from './media-derivatives.mjs';
import {MAX_IMAGE_BYTES} from '../studio/media-workspace.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const query=id=>"SELECT id,sha256,mime,bytes,width,height FROM staff_media_assets WHERE id='"+id+"'";
function privateDir(root,name){
 const dir=join(root,name);
 if(!existsSync(dir))mkdirSync(dir,{mode:0o700});
 const st=lstatSync(dir);ensure(st.isDirectory()&&!st.isSymbolicLink(),'Private staging directory must be a real directory');
 return dir;
}
async function main(){
 const [id,flag,...extra]=process.argv.slice(2);
 ensure(uuid.test(id??'')&&flag==='--prepare-private'&&!extra.length,'Usage: npm run media:prepare -- <asset UUID> --prepare-private');
 const root=git(process.cwd(),['rev-parse','--show-toplevel']);
 verifyOrigin(root);
 const config=parseLocalConfig(readFileSync(join(root,'studio/wrangler.staff.jsonc'),'utf8'));
 ensure(config.r2_buckets?.length===1&&config.r2_buckets[0].binding==='MEDIA'&&config.r2_buckets[0].bucket_name==='rr-media-staging','Expected private staging R2 binding');
 const rows=staffD1(root,query(id));ensure(rows.length===1&&rows[0].id===id&&Number.isSafeInteger(rows[0].bytes)&&rows[0].bytes>0&&rows[0].bytes<=MAX_IMAGE_BYTES,'Registered asset unavailable or invalid');
 const row=rows[0];
 // No original or derivative is written to a tracked/public directory.
 const staging=privateDir(root,'.rr-editorial'),media=privateDir(staging,'media');
 git(root,['check-ignore','--','.rr-editorial/media/probe.webp']);
 const temp=mkdtempSync(join(tmpdir(),'rr-media-private-'));
 let output;
 try{
  const original=join(temp,'original.bin');
  npmRun('npx',['wrangler@4.169.1','r2','object','get','rr-media-staging/private/'+id,'--remote','--file',original,'--config','studio/wrangler.staff.jsonc'],root);
  const stat=lstatSync(original);ensure(stat.isFile()&&!stat.isSymbolicLink()&&stat.size===row.bytes,'Downloaded original size mismatch');
  const {manifest,outputs}=await createDerivatives(readFileSync(original),row);
  const current=staffD1(root,query(id));ensure(current.length===1&&JSON.stringify(current[0])===JSON.stringify(row),'Original registration changed');
  output=mkdtempSync(join(media,id+'-'));
  for(const item of outputs)writeFileSync(join(output,item.descriptor.file),item.data,{flag:'wx',mode:0o600});
  writeFileSync(join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Private image derivatives prepared:',output);
  for(const item of manifest.variants)console.log(item.variant+': '+item.width+' x '+item.height+' · '+item.bytes+' bytes');
  console.log('Not authorized for publication. No R2 writes or Git changes performed.');
 }catch(e){if(output)rmSync(output,{recursive:true,force:true});throw e}
 finally{rmSync(temp,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('Private image preparation failed:',e.message);process.exitCode=1});
