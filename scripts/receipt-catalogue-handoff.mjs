// Trusted local operator workflow. No receipt imports or background execution.
import {ensure} from './public-release-bridge.mjs';
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);

// Optional flags are deliberately ordered: [--record [--sync-catalogue]].
// Remaining arguments (e.g. historical CI evidence) belong to the caller.
export function parseCatalogueHandoffFlags(args,{allowRecord=true}={}){
 const remaining=[...args];
 const syncCatalogue=remaining.at(-1)==='--sync-catalogue';
 if(syncCatalogue)remaining.pop();
 const record=remaining.at(-1)==='--record';
 if(record)remaining.pop();
 ensure(!remaining.includes('--record')&&!remaining.includes('--sync-catalogue')&&(!syncCatalogue||record)&&(!record||allowRecord),'Catalogue handoff requires --record --sync-catalogue during deployment verification');
 return {record,syncCatalogue,remaining};
}

async function verifiedSync(root,id,mode,options){
 // Lazy import: the verification engine itself imports release CLI helpers.
 const {synchronisePublicCatalogue}=await import('./public-member-catalogue-sync.mjs');
 return synchronisePublicCatalogue(root,id,mode,options);
}

// Registration must resolve to the exact acknowledged receipt hash before the
// verified engine runs. The receipt remains durable if the second step fails.
export async function registerReceiptAndHandoff({root,id,expectedHash,register,syncCatalogue=false,sync=verifiedSync,log=console.log,warn=console.error}){
 ensure(typeof root==='string'&&root.length>0&&uuid(id)&&digest(expectedHash)&&typeof register==='function'&&typeof syncCatalogue==='boolean','Invalid receipt handoff request');
 let hash;
 try{
  hash=await register();
  ensure(hash===expectedHash,'Receipt registration did not acknowledge the exact expected hash');
 }catch(error){
  warn('Staff receipt registration not confirmed. No catalogue handoff attempted; inspect the staff ledger before retrying.');
  throw error;
 }
 log('Private staff deployment receipt recorded:',hash);
 if(!syncCatalogue)return {receiptHash:hash,catalogueOutcome:'not-requested'};
 try{
  const result=await sync(root,id,'--apply',{expectedReceiptHash:hash});
  ensure(result&&['inserted','already-synced','reconciled'].includes(result.outcome)&&typeof result.contentKey==='string'&&result.contentKey.startsWith('rr-'),'Unexpected catalogue synchronisation result');
  log('Member catalogue handoff:',result.outcome,result.contentKey);
  log('No editorial publication status, premium body, entitlement, bookmark or collection was written.');
  return {receiptHash:hash,catalogueOutcome:result.outcome};
 }catch{
  // No automatic retry or rollback across independent databases. A failed
  // response may follow a committed member insert; inspect via read-only check.
  warn('Staff receipt remains recorded. Member catalogue handoff not confirmed; do not repeat receipt registration.');
  warn('Recovery: node scripts/public-member-catalogue-sync.mjs '+id+' --check');
  warn('Only if the check reports eligible for insertion, review and run --apply separately. Resolve any conflict or verification failure first.');
  return {receiptHash:hash,catalogueOutcome:'not-confirmed'};
 }
}
