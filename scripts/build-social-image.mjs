import {readFileSync,mkdirSync,existsSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import sharp from 'sharp';
import {fallbackSocialImage as fallback} from '../src/lib/social-image.mjs';

// Rasterize the checked-in vector artwork. No fonts, network, editorial or R2 inputs.
export async function brandSocialImage(root){
 const asset=name=>readFileSync(join(root,'public/brand',name));
 const mark=await sharp(asset('monogram.svg')).resize(270,177,{fit:'inside'}).png().toBuffer();
 const word=await sharp(asset('wordmark.svg')).resize(900,104,{fit:'inside'}).png().toBuffer();
 const mm=await sharp(mark).metadata(),wm=await sharp(word).metadata();
 const frame=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect x="20" y="20" width="1160" height="590" fill="none" stroke="#08223D" stroke-width="2"/><path d="M100 75H1100M100 555H1100" stroke="#C99B2B" stroke-width="4"/><path d="M420 355H780" stroke="#C99B2B" stroke-width="3"/></svg>');
 return sharp({create:{width:fallback.width,height:fallback.height,channels:3,background:'#FFFFFF'}})
 .composite([{input:frame},{input:mark,left:Math.floor((1200-mm.width)/2),top:135},{input:word,left:Math.floor((1200-wm.width)/2),top:400}])
 .flatten({background:'#FFFFFF'}).png({compressionLevel:9}).toBuffer();
}
export async function buildSocialImage(root){
 const dir=join(root,'dist/brand'),path=join(root,'dist',fallback.src.slice(1));
 if(!existsSync(dir))mkdirSync(dir,{recursive:true});
 if(!lstatSync(dir).isDirectory()||lstatSync(dir).isSymbolicLink())throw Error('Unexpected brand output directory');
 const b=await brandSocialImage(root);
 const metadata=await sharp(b).metadata();
 if(metadata.format!=='png'||metadata.width!==fallback.width||metadata.height!==fallback.height||metadata.exif||metadata.icc||metadata.xmp||b.length>1024*1024)throw Error('Invalid branded social image');
 // Astro clears dist on each build; refuse unexpected source or route collisions.
 await sharp(b).toFile(path+'.tmp.png');
 const {renameSync,rmSync}=await import('node:fs');
 try{if(existsSync(path))throw Error('Branded social image output collision');renameSync(path+'.tmp.png',path)}finally{rmSync(path+'.tmp.png',{force:true})}
 return path;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)buildSocialImage(process.cwd()).then(()=>console.log('Branded social preview PNG generated')).catch(e=>{console.error('Social image build failed:',e.message);process.exitCode=1});
