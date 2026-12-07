import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';
import {mediaDigest,inspectSanitizedWebp,reserveMediaBudget,prepareServerDerivatives,storeServerDerivative,specs,PUBLIC_MEDIA_LIMITS} from '../publishing/server-media.mjs';

const now=1796600000,account={state:'available',bytes:1000,infrequentBytes:0};
function dbFixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../publishing/migrations/0002_public_media_budget.sql',import.meta.url),'utf8'));
 return {sql,db:{prepare:q=>({bind:(...a)=>({first:async()=>sql.prepare(q).get(...a)??null})})}};
}
test('budget reserves worst-case bytes and counts attempts atomically; month changes do not reset storage',async()=>{
 const {sql,db}=dbFixture();try{
  const first=await reserveMediaBudget(db,specs,account,now);assert.equal(first.attempts,2);assert.equal(first.reserved_bytes,specs[0].maxBytes+specs[1].maxBytes);
  sql.exec('UPDATE public_media_budget SET attempts=999');
  await assert.rejects(reserveMediaBudget(db,specs,account,now),/budget exhausted/);
  assert.equal((await reserveMediaBudget(db,[specs[0]],account,now)).attempts,1000);
  const next=await reserveMediaBudget(db,[specs[0]],account,now+32*86400);assert.equal(next.attempts,1);assert.ok(next.reserved_bytes>first.reserved_bytes);
  await assert.rejects(reserveMediaBudget(db,[specs[0]],account,now),/budget exhausted/);
  await assert.rejects(reserveMediaBudget(db,specs,{state:'unavailable'},now+32*86400),/Account storage protection/);
  await assert.rejects(reserveMediaBudget(db,specs,{...account,bytes:9e9},now+32*86400),/Account storage protection/);
  sql.exec('UPDATE public_media_budget SET reserved_bytes='+PUBLIC_MEDIA_LIMITS.bytes);
  await assert.rejects(reserveMediaBudget(db,[specs[0]],account,now+32*86400),/budget exhausted/);
 }finally{sql.close()}
});
async function fixture(){
 const original=new Uint8Array(await sharp({create:{width:800,height:400,channels:3,background:'#456789'}}).png().toBuffer());
 const source={id:'12345678-1234-4234-8234-123456789abc',sha256:await mediaDigest(original),bytes:original.length,mime:'image/png',width:800,height:400};
 const {sql,db}=dbFixture(),requests=[];
 const images={
  input(input){return {transform(options){return {async output(o){
   requests.push({options,o});const b=await sharp(Buffer.from(await new Response(input).arrayBuffer())).resize({width:options.width,height:options.height,fit:'inside',withoutEnlargement:true}).webp({quality:o.quality}).toBuffer();
   return {response:()=>new Response(b,{headers:{'Content-Type':'image/webp'}})};
  }}}}},
  async info(input){const m=await sharp(Buffer.from(await new Response(input).arrayBuffer())).metadata();return {width:m.width,height:m.height}}
 };
 let reads=0;
 const args={source,privateBucket:{async get(key){assert.equal(key,'private/'+source.id);reads++;return {size:original.length,arrayBuffer:async()=>original.buffer.slice(original.byteOffset,original.byteOffset+original.byteLength)}}},images,budgetDb:db,accountStorage:async()=>account,authorize:async()=>true,now};
 return {args,sql,requests,original,reads:()=>reads};
}
test('server transforms registered exact original and returns only public derivative metadata',async()=>{
 const f=await fixture();try{
  const outputs=await prepareServerDerivatives(f.args);
  assert.equal(outputs.length,2);assert.equal(f.requests.length,2);
  assert.deepEqual(outputs.map(x=>[x.descriptor.width,x.descriptor.height]),[[800,400],[480,240]]);
  for(const {bytes,descriptor:d} of outputs){assert.equal(await mediaDigest(bytes),d.sha256);assert.ok(d.src.startsWith('/portal-media/'));assert.ok(!JSON.stringify(d).includes(f.args.source.id));assert.equal(d.mime,'image/webp')}
  assert.equal(f.requests[0].options.fit,'scale-down');assert.equal(f.requests[0].o.anim,false);
 }finally{f.sql.close()}
});
test('approval failure, original corruption and cost protection block transformation',async()=>{
 const f=await fixture();try{
  await assert.rejects(prepareServerDerivatives({...f.args,authorize:async()=>false}),/approval required/);assert.equal(f.reads(),0);
  await assert.rejects(prepareServerDerivatives({...f.args,source:{...f.args.source,sha256:'a'.repeat(64)}}),/integrity mismatch/);
  await assert.rejects(prepareServerDerivatives({...f.args,accountStorage:async()=>({state:'unavailable'})}),/storage protection/);
  assert.equal(f.requests.length,0);assert.equal(f.sql.prepare('SELECT attempts FROM public_media_budget').get().attempts,0);
 }finally{f.sql.close()}
});
test('strict WebP validation rejects metadata chunks, animation flags and trailing data',async()=>{
 const f=await fixture();try{
  const [o]=await prepareServerDerivatives({...f.args,thumbnail:false}),b=Buffer.from(o.bytes);
  assert.deepEqual(inspectSanitizedWebp(o.bytes,specs[0]),{width:800,height:400});
  const extra=Buffer.concat([b,Buffer.from('EXIF\x00\x00\x00\x00')]);extra.writeUInt32LE(extra.length-8,4);
  assert.throws(()=>inspectSanitizedWebp(extra,specs[0]),/Unsupported derivative chunk/);
  assert.throws(()=>inspectSanitizedWebp(Buffer.concat([b,Buffer.from([1])]),specs[0]),/Invalid derivative container/);
 }finally{f.sql.close()}
});
test('conditional immutable storage verifies readback and never overwrites conflicting data',async()=>{
 const f=await fixture();try{
  const [output]=await prepareServerDerivatives({...f.args,thumbnail:false}),map=new Map();let writes=0;
  const bucket={async put(key,b,options){assert.equal(options.onlyIf.get('If-None-Match'),'*');if(map.has(key))return null;writes++;map.set(key,Uint8Array.from(b));return {}},async get(key){const b=map.get(key);return b?{size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}:null}};
  await assert.rejects(storeServerDerivative(bucket,output,async()=>false),/approval required/);assert.equal(writes,0);
  assert.deepEqual(await storeServerDerivative(bucket,output,async()=>true),output.descriptor);
  await storeServerDerivative(bucket,output,async()=>true);assert.equal(writes,1);
  const key=[...map.keys()][0];map.get(key)[24]^=1;
  await assert.rejects(storeServerDerivative(bucket,output,async()=>true),/integrity mismatch/);assert.equal(writes,1);
 }finally{f.sql.close()}
});
