import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const origin='https://ruleandratio.in';
export function plan(urls,eligible,receipts=[]){
 const allowed=new Set(eligible),sent=new Set(receipts);
 if(!Array.isArray(urls)||!urls.length)throw Error('Explicit changed URL list required');
 for(const value of urls){
  const u=new URL(value);
  if(u.origin!==origin||u.username||u.password||u.search||u.hash||u.href!==value||!allowed.has(value))throw Error('Not an eligible production canonical: '+value);
 }
 const pending=[...new Set(urls)].filter(u=>!sent.has(u));
 if(pending.length>10000)throw Error('Batch exceeds protocol limit');
 return {host:new URL(origin).hostname,urlList:pending,mode:'dry-run'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==5)throw Error('Usage: node scripts/indexnow-plan.mjs changed.json verified-canonicals.json receipts.json');
 const [changed,eligible,receipts]=process.argv.slice(2).map(p=>JSON.parse(readFileSync(p,'utf8')));
 console.log(JSON.stringify(plan(changed,eligible,receipts),null,2));
}
