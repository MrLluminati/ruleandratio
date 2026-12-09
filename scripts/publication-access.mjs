// Server-side release verification only. Never send Access credentials to APIs,
// account/staff Workers, arbitrary hosts, or redirect targets.
const canonical='ruleandratio.in';
const immutable=/^[a-f0-9]{8,64}\.ruleandratio\.pages\.dev$/;
function checkedUrl(value){
 let u;
 try{u=new URL(value)}catch{throw Error('Invalid publication verification URL')}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||
    !(u.hostname===canonical||immutable.test(u.hostname)))throw Error('Unexpected publication verification destination');
 return u;
}
export function publicationAccessHeaders(env=process.env){
 const id=env.RR_ACCESS_CLIENT_ID,secret=env.RR_ACCESS_CLIENT_SECRET;
 // The public-launch workflow remains usable without a service token.
 if(id===undefined&&secret===undefined)return {};
 if(typeof id!=='string'||typeof secret!=='string'||!id.length||!secret.length||
    id.length>512||secret.length>512||!/^[\x21-\x7e]+$/.test(id)||!/^[\x21-\x7e]+$/.test(secret))
  throw Error('Set both RR_ACCESS_CLIENT_ID and RR_ACCESS_CLIENT_SECRET locally, or unset both');
 return {'CF-Access-Client-Id':id,'CF-Access-Client-Secret':secret};
}
export async function publicationFetch(url,{accept,env=process.env,fetchImpl=globalThis.fetch}={}){
 const destination=checkedUrl(url);
 const headers={'Cache-Control':'no-cache',...(accept?{'Accept':accept}:{}),...publicationAccessHeaders(env)};
 let r;
 try{
  r=await fetchImpl(destination.href,{method:'GET',redirect:'error',signal:AbortSignal.timeout(30000),headers});
 }catch{
  // Do not propagate a network error which might contain request details.
  throw Error('Publication verification request failed (network error or redirect; check Access configuration)');
 }
 // The native fetch redirect mode already rejects redirects; this also fails
 // closed if a test or alternative transport returns a redirect response.
 if(r.redirected||r.status!==200)throw Error('Publication verification endpoint did not return HTTP 200; check Access configuration');
 return r;
}
