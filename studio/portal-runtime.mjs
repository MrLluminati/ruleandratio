// Only the explicitly selected portal-staff entrypoint can enable this runtime.
import {portalReadiness,publishPortalArticle,cancelPortalPublication} from './portal-activation.mjs';
import {readerOrigin,readerContextPath} from '../publishing/public-reader.mjs';
import {publicPayloadHash} from '../publishing/public-catalogue.mjs';
import {accountStorage} from './media-usage.mjs';
const check=(v)=>{if(!v)throw Error('Staging publication infrastructure unavailable')};
export function createPortalRuntime(env,readerContext){
 if(env.APP_MODE!=='staff'||env.APP_ORIGIN!=='https://admin-staging.ruleandratio.in'||env.PORTAL_PUBLISHING_MODE!=='staging')return null;
 const configured=()=>check(env.DB&&env.PUBLIC_CONTENT&&env.MEDIA&&env.PUBLIC_MEDIA&&env.IMAGES&&env.PUBLIC_READER&&typeof env.PUBLIC_READER.fetch==='function'&&/^[a-f0-9]{32}$/i.test(env.R2_METRICS_ACCOUNT_ID??'')&&typeof env.R2_METRICS_TOKEN==='string'&&env.R2_METRICS_TOKEN.trim());
 const argsFor=async(args)=>{
  configured();check(args.staffDb===env.DB);
  const r=await env.PUBLIC_READER.fetch(new Request(readerOrigin+readerContextPath,{redirect:'manual'}));
  check(r.status===200&&r.headers.get('X-Robots-Tag')?.includes('noindex')&&await r.text()===await publicPayloadHash(JSON.stringify(readerContext)));
  return {...args,mode:'staging',readerContext,reader:env.PUBLIC_READER,privateBucket:env.MEDIA,images:env.IMAGES,publicDb:env.PUBLIC_CONTENT,derivativeBucket:env.PUBLIC_MEDIA,accountStorage:()=>accountStorage({accountId:env.R2_METRICS_ACCOUNT_ID,token:env.R2_METRICS_TOKEN})};
 };
 return {
  inspect:async args=>portalReadiness(await argsFor(args)),
  async execute(action,args){
   const resolved=await argsFor(args);
   if(action==='portal-cancel')return cancelPortalPublication(resolved);
   if(action==='portal-retry')return publishPortalArticle({...resolved,requiredJobId:args.jobId});
   if(action==='portal-publish')return publishPortalArticle(resolved);
   throw Error('Unknown portal action');
  },
  async history(args){
   check(args.staffDb===env.DB&&args.actor.kind==='staff'&&args.actor.status==='active'&&['owner','admin'].includes(args.actor.role));
   const active=await env.DB.prepare("SELECT id FROM staff_accounts WHERE id=? AND status='active' AND role=?").bind(args.actor.id,args.actor.role).first();check(active);
   return (await env.DB.prepare("SELECT state,created_at,payload_sha256 FROM portal_publication_jobs WHERE document_id=? ORDER BY created_at DESC,id DESC LIMIT 20").bind(args.documentId).all()).results;
  }
 };
}
