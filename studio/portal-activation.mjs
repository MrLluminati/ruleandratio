// Internal staging-only first-publication orchestration; no HTTP mutation route.
import {loadPortalApproval,portalApprovalQuery} from './editorial-workspace.mjs';
import {preparePortalSnapshot,preflightPortalSnapshot} from './portal-publication.mjs';
import {publicPayloadHash,validatePublicSnapshot,articlePath,readPublishedArticle} from '../publishing/public-catalogue.mjs';
import {publicMediaDescriptors,readVerifiedDerivative} from '../publishing/public-media-contract.mjs';
import {readerOrigin,renderArticle} from '../publishing/public-reader.mjs';
import {mediaDigest} from '../publishing/media-format.mjs';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status})};
const check=(ok,message,status)=>{if(!ok)fail(message,status)};
const uuid=()=>crypto.randomUUID(),sha=s=>publicPayloadHash(s);
const statement=(db,q,...args)=>db.prepare(q).bind(...args);
const first=(db,q,...args)=>statement(db,q,...args).first();
const rowFor=(db,id)=>first(db,"SELECT * FROM portal_publication_jobs WHERE document_id=? AND state<>'cancelled'",id);
const fence=(db,j)=>first(db,'SELECT disposition FROM public_activation_fences WHERE revision_id=?',j.revision_id);
async function authorizeActor(db,actor){
 check(actor?.kind==='staff'&&actor.status==='active'&&['owner','admin'].includes(actor.role)&&await first(db,"SELECT id FROM staff_accounts WHERE id=? AND role=? AND status='active'",actor.id,actor.role),'Administrator required',403);
}
function runtime(args){
 check(args.mode==='staging'&&args.readerContext?.shell&&Array.isArray(args.readerContext?.inventory?.paths)&&Array.isArray(args.readerContext?.inventory?.slugs)&&args.reader&&typeof args.reader.fetch==='function','Staging publishing unavailable',503);
 check(Number.isSafeInteger(args.now)&&args.now>0&&args.now<=253402300799,'Invalid publication clock');
}
function preflight(context,payload,path,now){
 check(articlePath(payload.type,payload.slug)===path&&!context.inventory.paths.includes(path)&&!context.inventory.slugs.includes(payload.slug),'Public route conflicts with existing static content');
 // Exercise the actual reader's metadata/subject/statute/placement rendering.
 renderArticle(context.shell,context.inventory,{payload,path,generation:1,publishedAt:now,updatedAt:now});
}
async function checkedPayload(j){
 check(await sha(j.payload_json)===j.payload_sha256,'Publication job payload integrity failure');
 const p=validatePublicSnapshot(JSON.parse(j.payload_json));
 check(p.slug===j.slug&&articlePath(p.type,p.slug)===j.public_path,'Publication job route mismatch');
 return p;
}
async function begin(args){
 const {staffDb,actor,documentId,expected,now,readerContext}=args;
 const approval=await loadPortalApproval(staffDb,actor,documentId,expected,now);
 preflight(readerContext,preflightPortalSnapshot(approval),approval.binding.publicPath,now);
 check(!await first(args.publicDb,'SELECT id FROM public_routes WHERE slug=? OR path=?',approval.binding.slug,approval.binding.publicPath),'Public route already reserved');
 const prepared=await preparePortalSnapshot(args),b=prepared.binding;
 check(await sha(JSON.stringify(b))===await sha(JSON.stringify(approval.binding)),'Approval changed during preparation');
 preflight(readerContext,prepared.payload,b.publicPath,now);
 const jobId=uuid(),routeId=uuid(),revisionId=uuid(),bindingHash=await sha(JSON.stringify(b)),guardId=uuid();
 const guard=portalApprovalQuery(actor,b);
 // A single staff transaction revalidates exact approval, inserts the durable
 // job, and writes an audit event (trigger). Concurrent changes cannot slip in.
 try{
  await staffDb.batch([
   statement(staffDb,'INSERT INTO portal_publication_jobs(id,document_id,slug,public_path,route_id,revision_id,revision_hash,review_id,reviewer_id,generation,binding_sha256,requested_by,payload_json,payload_sha256,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS('+guard.sql+')',jobId,documentId,b.slug,b.publicPath,routeId,revisionId,b.revisionHash,b.reviewId,b.reviewerId,b.generation,bindingHash,actor.id,prepared.payloadJson,prepared.payloadSha256,now,...guard.args),
   statement(staffDb,'INSERT INTO studio_mutation_guards VALUES (?,CASE WHEN EXISTS(SELECT 1 FROM portal_publication_jobs WHERE id=?) THEN 1 ELSE 0 END)',guardId,jobId),
   statement(staffDb,'DELETE FROM studio_mutation_guards WHERE id=?',guardId)
  ]);
 }catch{
  // A competing attempt or uncertain response: only resume the exact job.
  const existing=await rowFor(staffDb,documentId);
  check(existing&&existing.binding_sha256===bindingHash,'Publication request changed or conflicted');
  return existing;
 }
 const job=await rowFor(staffDb,documentId);
 check(job&&job.id===jobId,'Publication job not available');
 return job;
}
async function exactActive(db,j){
 const row=await first(db,'SELECT p.id,p.active_revision,p.generation,p.status,r.payload_sha256,r.payload_json FROM public_routes p JOIN public_revisions r ON r.route_id=p.id AND r.id=p.active_revision WHERE p.path=?',j.public_path);
 check(row&&row.id===j.route_id&&row.active_revision===j.revision_id&&row.generation===1&&row.status==='published'&&row.payload_sha256===j.payload_sha256&&row.payload_json===j.payload_json,'Public activation does not match job');
 const article=await readPublishedArticle(db,j.public_path);
 check(article&&await sha(JSON.stringify(article.payload))===j.payload_sha256,'Public catalogue readback failed');
}
async function activate(args,j,payload){
 const db=args.publicDb;
 let f=await fence(db,j);
 if(!f){
  for(const d of publicMediaDescriptors(payload))await readVerifiedDerivative(args.derivativeBucket,d);
  // Fence, route, immutable revision and active pointer share one D1 batch.
  // Replaying after a lost response never creates a second route or revision.
  try{
   await db.batch([
    statement(db,"INSERT INTO public_activation_fences VALUES (?,'activated',?)",j.revision_id,args.now),
    statement(db,"INSERT INTO public_routes(id,slug,kind,path,origin,status,created_at,updated_at) VALUES (?,?,?,?,'portal','reserved',?,?)",j.route_id,j.slug,payload.type,j.public_path,j.created_at,j.created_at),
    statement(db,'INSERT INTO public_revisions(route_id,id,created_at,payload_json,payload_sha256) VALUES (?,?,?,?,?)',j.route_id,j.revision_id,j.created_at,j.payload_json,j.payload_sha256),
    statement(db,"UPDATE public_routes SET status='published',active_revision=?,generation=1,first_published_at=?,updated_at=? WHERE id=? AND generation=0 AND status='reserved'",j.revision_id,args.now,args.now,j.route_id)
   ]);
  }catch{
   f=await fence(db,j);
   check(f,'Public activation interrupted or route conflict; retry or cancel before activation',503);
  }
  f=await fence(db,j);
 }
 check(f?.disposition==='activated','Publication was cancelled before activation');
 await exactActive(db,j);
}
async function verifyDelivery(args,j,payload){
 const response=await args.reader.fetch(new Request(readerOrigin+j.public_path,{redirect:'error'}));
 check(response.status===200&&response.headers.get('Content-Type')?.startsWith('text/html')&&response.headers.get('X-RR-Public-Payload-SHA256')===j.payload_sha256&&response.headers.get('X-RR-Public-Generation')==='1'&&response.headers.get('X-Robots-Tag')?.includes('noindex'),'Staging article delivery not verified',503);
 // Consume the body; an interrupted stream is not successful delivery.
 check((await response.text()).length>0,'Staging article delivery incomplete',503);
 for(const d of publicMediaDescriptors(payload)){
  const r=await args.reader.fetch(new Request(readerOrigin+d.src,{redirect:'error'}));
  check(r.status===200&&r.headers.get('Content-Type')==='image/webp'&&r.headers.get('Content-Length')===String(d.bytes),'Staging image delivery not verified',503);
  const bytes=new Uint8Array(await r.arrayBuffer());
  check(bytes.length===d.bytes&&await mediaDigest(bytes)===d.sha256,'Staging image bytes differ',503);
 }
 await exactActive(args.publicDb,j);
}
async function finish(args,j,state){
 await authorizeActor(args.staffDb,args.actor);
 await statement(args.staffDb,'UPDATE portal_publication_jobs SET state=?,finished_at=?,finished_by=? WHERE id=? AND state=?',state,args.now,args.actor.id,j.id,'ready').run();
 const current=await first(args.staffDb,'SELECT * FROM portal_publication_jobs WHERE id=?',j.id);
 check(current?.state===state,'Publication job reconciliation conflict');
 return {state:current.state,path:current.public_path,payloadSha256:current.payload_sha256,jobId:current.id};
}
export async function publishPortalArticle(args){
 runtime(args);await authorizeActor(args.staffDb,args.actor);
 let j=await rowFor(args.staffDb,args.documentId);
 if(args.requiredJobId!==undefined)check(j?.id===args.requiredJobId,'Publication recovery job changed');
 if(!j)j=await begin(args);
 check(j.revision_hash===args.expected?.revisionHash&&j.review_id===args.expected?.reviewId&&j.generation===args.expected?.generation,'Publication job belongs to a different revision');
 const payload=await checkedPayload(j);
 preflight(args.readerContext,payload,j.public_path,args.now);
 if(j.state==='verified'){
  await exactActive(args.publicDb,j);
  return {state:j.state,path:j.public_path,payloadSha256:j.payload_sha256,jobId:j.id};
 }
 check(j.state==='ready'&&args.now>=j.created_at,'Publication job unavailable');
 const approval=await loadPortalApproval(args.staffDb,args.actor,args.documentId,args.expected,args.now);
 check(await sha(JSON.stringify(approval.binding))===j.binding_sha256,'Publication approval binding changed');
 await activate(args,j,payload);
 await verifyDelivery(args,j,payload);
 return finish(args,j,'verified');
}
// Safe only before activation: a durable public fence wins against a concurrent
// activation batch. Never cancel an already activated/uncertain publication.
export async function cancelPortalPublication(args){
 runtime(args);await authorizeActor(args.staffDb,args.actor);
 const j=await rowFor(args.staffDb,args.documentId);
 check(j?.state==='ready'&&args.jobId===j.id&&args.now>=j.created_at,'Ready publication job required');
 try{await statement(args.publicDb,"INSERT INTO public_activation_fences VALUES (?,'cancelled',?)",j.revision_id,args.now).run()}catch{}
 const f=await fence(args.publicDb,j);
 check(f?.disposition==='cancelled','Publication already activated or cancellation unconfirmed; reconcile instead');
 return finish(args,j,'cancelled');
}

// Internal UI projection. Verification is a recorded observation, not a live guarantee.
export async function portalReadiness(args){
 runtime(args);await authorizeActor(args.staffDb,args.actor);
 const j=await rowFor(args.staffDb,args.documentId);
 if(j){
  const payload=await checkedPayload(j);
  const same=j.revision_hash===args.expected?.revisionHash&&j.review_id===args.expected?.reviewId&&j.generation===args.expected?.generation;
  if(j.state==='verified'){
   let active=false;
   try{preflight(args.readerContext,payload,j.public_path,args.now);await exactActive(args.publicDb,j);active=true}catch{}
   return {state:same?'verified':'earlier',path:active?j.public_path:null,finishedAt:j.finished_at};
  }
  check(j.state==='ready','Unknown publication job state');
  const f=await fence(args.publicDb,j);
  return {state:'ready',jobId:j.id,canRetry:same&&f?.disposition!=='cancelled',canCancel:f?.disposition!=='activated',activated:f?.disposition==='activated',cancelled:f?.disposition==='cancelled'};
 }
 const approval=await loadPortalApproval(args.staffDb,args.actor,args.documentId,args.expected,args.now);
 preflight(args.readerContext,preflightPortalSnapshot(approval),approval.binding.publicPath,args.now);
 check(!await first(args.publicDb,'SELECT id FROM public_routes WHERE slug=? OR path=?',approval.binding.slug,approval.binding.publicPath),'Public route already reserved');
 return {state:'eligible',path:approval.binding.publicPath};
}
