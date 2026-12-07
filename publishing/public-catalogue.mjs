// Public catalogue contract. This module has no staff/member bindings or private queries.
import MarkdownIt from 'markdown-it';
import {validArticleSeo} from '../src/lib/article-seo.mjs';

const sections=Object.freeze({education:'education',research:'research',legislation:'bare-acts',procedure:'procedures',institution:'institutions',news:'news',judgment:'judgments',statute:'bare-acts/acts'});
const portalKinds=new Set(['education','research','legislation','procedure','institution']);
const slugPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
const encoder=new TextEncoder();
const md=new MarkdownIt({html:true});
export const maxPayloadBytes=262144;
export const maxBodyBytes=196608;
const fail=()=>{throw Error('Invalid public article snapshot')};
const ensure=value=>{if(!value)fail()};
const own=(value,required,optional=[])=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype&&required.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>required.includes(k)||optional.includes(k));
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
const slug=v=>typeof v==='string'&&v.length<=80&&slugPattern.test(v);
const time=v=>Number.isSafeInteger(v)&&v>0&&v<=253402300799;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const sourceUrl=v=>{try{const u=new URL(v);return text(v,2048)&&['http:','https:'].includes(u.protocol)&&!u.username&&!u.password}catch{return false}};
export function articlePath(kind,value){
 ensure(Object.hasOwn(sections,kind)&&slug(value)&&!(kind==='news'&&value==='digests'));
 return '/'+sections[kind]+'/'+value+'/';
}
const forbiddenSlug=v=>['editorial-workflow-test','premium-workflow-test','testing-image-upload','image-test-2'].includes(v)||v.startsWith('rr-test-');
const cleanMarkdown=body=>{
 if(typeof body!=='string'||!body.trim()||encoder.encode(body).length>maxBodyBytes||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(body)||/rr-(?:inline-image|public-inline):/i.test(body))return false;
 const inspect=tokens=>tokens.every(t=>!['html_block','html_inline','image'].includes(t.type)&&(!t.children||inspect(t.children)));
 return inspect(md.parse(body,{}));
};
// v1 foundation accepts text-only approved-public snapshots. Media has its own
// future versioned contract; raw HTML, image tokens and private markers are rejected.
export function validatePublicSnapshot(p){
 ensure(own(p,['schema','slug','type','title','description','areas','jurisdiction','author','authorType','reviewer','reviewedAt','sources','body'],['seo','statuteRefs']));
 ensure(p.schema==='rr.public-article.v1'&&portalKinds.has(p.type)&&slug(p.slug)&&!forbiddenSlug(p.slug));
 ensure(text(p.title,300)&&text(p.description,600)&&text(p.jurisdiction,200)&&text(p.author,200)&&['Person','Organization'].includes(p.authorType)&&text(p.reviewer,200)&&date(p.reviewedAt));
 ensure(Array.isArray(p.areas)&&p.areas.length>=1&&p.areas.length<=40&&p.areas.every(slug)&&new Set(p.areas).size===p.areas.length);
 ensure(Array.isArray(p.sources)&&p.sources.length>=1&&p.sources.length<=100&&p.sources.every(s=>own(s,['title','url','kind'],['pinpoint'])&&text(s.title,500)&&sourceUrl(s.url)&&['primary','secondary'].includes(s.kind)&&(s.kind==='primary'?text(s.pinpoint,1000):s.pinpoint===undefined||text(s.pinpoint,1000)))&&p.sources.some(s=>s.kind==='primary'));
 ensure(validArticleSeo(p.seo));
 if(p.statuteRefs!==undefined)ensure(Array.isArray(p.statuteRefs)&&p.statuteRefs.length<=100&&p.statuteRefs.every(s=>own(s,['act'],['provision'])&&slug(s.act)&&(s.provision===undefined||slug(s.provision))));
 ensure(cleanMarkdown(p.body)&&encoder.encode(JSON.stringify(p)).length<=maxPayloadBytes);
 return p;
}
export async function publicPayloadHash(raw){
 const digestBytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(raw)));
 return Array.from(digestBytes,b=>b.toString(16).padStart(2,'0')).join('');
}
export async function validatePublicRow(row){
 try{
  ensure(row&&row.origin==='portal'&&row.status==='published'&&uuidPattern.test(row.route_id)&&uuidPattern.test(row.revision_id)&&Number.isSafeInteger(row.generation)&&row.generation>=1);
  ensure(time(row.first_published_at)&&time(row.updated_at)&&time(row.revision_created_at)&&row.first_published_at<=row.updated_at&&row.revision_created_at<=row.updated_at);
  ensure(typeof row.payload_json==='string'&&encoder.encode(row.payload_json).length<=maxPayloadBytes&&digest.test(row.payload_sha256)&&await publicPayloadHash(row.payload_json)===row.payload_sha256);
  const payload=validatePublicSnapshot(JSON.parse(row.payload_json));
  ensure(payload.slug===row.slug&&payload.type===row.kind&&articlePath(payload.type,payload.slug)===row.path&&Date.parse(payload.reviewedAt+'T00:00:00Z')<=row.revision_created_at*1000);
  return {path:row.path,generation:row.generation,publishedAt:row.first_published_at,updatedAt:row.updated_at,payload};
 }catch{throw Error('Public catalogue integrity check failed')}
}
// Only the selected published revision is readable. Missing, reserved, withdrawn,
// and legacy static reservations return null. Corruption is not a fallback signal.
export async function readPublishedArticle(db,path){
 if(typeof path!=='string'||path.length>120||!/^\/(?:education|research|bare-acts|procedures|institutions)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(path))return null;
 const row=await db.prepare('SELECT p.id AS route_id,r.id AS revision_id,p.slug,p.kind,p.path,p.origin,p.status,p.generation,p.first_published_at,p.updated_at,r.created_at AS revision_created_at,r.payload_json,r.payload_sha256 FROM public_routes p LEFT JOIN public_revisions r ON r.route_id=p.id AND r.id=p.active_revision WHERE p.path=? AND p.origin=? AND p.status=?').bind(path,'portal','published').first();
 return row?validatePublicRow(row):null;
}
