// Public policy configuration only. Never store private credential evidence or secrets here.
export const publisher=Object.freeze({name:'Rule & Ratio',operator:'Abhijeet Kumar',role:'Founder and Editor-in-Chief',location:'Patna, Bihar, India',email:'ruleandratio@gmail.com',fundingDisclosure:'The publication is personally funded and currently receives no sponsorship.',profileVerified:false});
export const policy=Object.freeze({publicMembershipsEnabled:false,paidSubscriptionsEnabled:false,grievanceTargetDays:30,correspondenceMonths:12,minimumReviewScore:90,contactFormEnabled:false});
// Policy effective date selected under the 30 December 2026 owner-authorized candidate preparation.
// This is a policy date, not a publication/deployment date; reconfirm at release.
export const revisions=Object.freeze(Object.fromEntries(['editorial','privacy','disclaimer'].map(key=>[key,Object.freeze({version:'1.0',effectiveDate:'2026-12-30'})])));
export function membershipDisclosure(settings=policy){
 return [settings.publicMembershipsEnabled?'Public memberships are offered.':'Public memberships are not offered.',settings.paidSubscriptionsEnabled?'Paid subscriptions are offered.':'Paid subscriptions are not offered.'].join(' ');
}
export const routes=Object.freeze({about:'/about/',editorial:'/editorial-policy/',corrections:'/editorial-policy/#corrections',contact:'/contact/',privacy:'/privacy/',disclaimer:'/disclaimer/'});
export const trustLinks=Object.freeze([{href:routes.about,label:'About'},{href:routes.editorial,label:'Editorial policy'},{href:routes.corrections,label:'Corrections'},{href:routes.contact,label:'Contact'},{href:routes.privacy,label:'Privacy policy'},{href:routes.disclaimer,label:'Disclaimer'}]);
export const disclaimers=Object.freeze({short:'General information only; not legal advice.',article:'This publication provides general legal information, not advice on individual matters. Consult the original legal sources and verify subsequent developments before relying on it.'});
// A planned service does not generate a public disclosure or enable any script.
// Activation is a separate approved change: add accurate disclosures, assess consent and processing,
// review provider arrangements, test actual requests, and update the policy revision/effective date.
export const services=Object.freeze([
 {id:'cloudflare-hosting',name:'Cloudflare hosting and security',status:'active',disclosure:'Provides hosting, content delivery, network security and technical logging. Request information may include IP address, device/browser details, requested resources, timestamps and response information.',url:'https://www.cloudflare.com/privacypolicy/'},
 {id:'cloudflare-analytics',name:'Cloudflare Web Analytics',status:'active',disclosure:'Measures website usage and performance. Its automatic measurement script is configured to exclude visitors in the EEA, United Kingdom and Switzerland; other delivery and security processing may still occur.',url:'https://developers.cloudflare.com/web-analytics/'},
 {id:'gmail',name:'Google Gmail',status:'active',disclosure:'Receives and stores editorial email correspondence.',url:'https://policies.google.com/privacy'},
 {id:'zaraz',name:'Cloudflare Zaraz',status:'disabled'},
 {id:'google-analytics',name:'Google Analytics',status:'planned'},
 {id:'google-tag-manager',name:'Google Tag Manager',status:'planned'},
 {id:'google-adsense',name:'Google AdSense',status:'planned'},
 {id:'contact-delivery',name:'Contact form delivery',status:'planned'}
].map(Object.freeze));
export function activeServiceDisclosures(registry=services){
 const ids=new Set();
 for(const item of registry){
  if(typeof item.id!=='string'||!item.id.trim()||typeof item.name!=='string'||!item.name.trim()||ids.has(item.id)||!['active','disabled','planned'].includes(item.status))throw new Error('Invalid service registry entry: '+item.id);
  ids.add(item.id);
  if(item.status==='active'){
  let url;try{url=new URL(item.url)}catch{}
  if(typeof item.disclosure!=='string'||!item.disclosure.trim()||url?.protocol!=='https:'||url.username||url.password)throw new Error('Active service requires approved disclosure and HTTPS policy link: '+item.id);
 }
 }
 return registry.filter(item=>item.status==='active');
}
