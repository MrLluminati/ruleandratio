import MarkdownIt from 'markdown-it';
import {JSDOM} from 'jsdom';

const parser=new MarkdownIt({html:false,linkify:false}).disable('image');
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const text=(s,max,optional=false)=>typeof s==='string'&&s.length<=max&&(optional||s.trim().length>0)&&! /[\u0000-\u001f\u007f]/u.test(s);
const markerPrefix=/rr-public-inline:/i;
const marker=/^\[\[rr-public-inline:([1-8])\]\]$/;
export function publicInlineImages(data){
 if(data?.inlineImages===undefined)return [];
 ensure(data.draft===false&&['education','research','legislation','procedure','institution'].includes(data.type),'Public inline images require a published supported article');
 const images=data.inlineImages;
 ensure(Array.isArray(images)&&images.length>=1&&images.length<=8,'Expected one to eight public inline image placements');
 for(const p of images){
  ensure(exact(p,['image','alt','caption','credit'])&&text(p.alt,500)&&text(p.caption,500,true)&&text(p.credit,300),'Invalid public inline image metadata');
  const v=p.image;
  ensure(exact(v,['src','sha256','width','height'])&&typeof v.sha256==='string'&&/^[a-f0-9]{64}$/.test(v.sha256)&&v.src==='/media/featured-'+v.sha256+'.webp'&&Number.isSafeInteger(v.width)&&Number.isSafeInteger(v.height)&&v.width>=1&&v.height>=1&&v.width<=1600&&v.height<=1600,'Invalid public inline image derivative reference');
 }
 return images;
}
export function validatePublicInline(data,body){
 const images=publicInlineImages(data),lines=body.replace(/\r\n?/g,'\n').split('\n'),found=[];
 for(const [i,line] of lines.entries()){
  if(!markerPrefix.test(line))continue;
  const m=marker.exec(line);
  ensure(m&&Number(m[1])===found.length+1&&(i===0||!lines[i-1].trim())&&(i===lines.length-1||!lines[i+1].trim()),'Public inline markers must be consecutive standalone paragraphs');
  found.push(line);
 }
 ensure(found.length===images.length,'Public inline marker count differs from metadata');
 if(found.length){
  const tokens=parser.parse(body,{});
  const actual=tokens.filter((t,i)=>t.type==='inline'&&tokens[i-1]?.type==='paragraph_open'&&tokens[i-1].level===0&&tokens[i+1]?.type==='paragraph_close'&&markerPrefix.test(t.content)).map(t=>t.content);
  ensure(actual.length===found.length&&actual.every((s,i)=>s===found[i]),'Public inline marker must be a top-level paragraph outside code or other formatting');
 }
 return images;
}

// Only the trusted static Markdown output is parsed here. Editor-supplied
// image metadata is inserted using escaped text and strict derivative URLs.
const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function inlineFigure(p){
 const v=p.image;
 return '<figure class="publication-image article-inline-image"><div class="publication-image-frame"><img src="'+escapeHtml(v.src)+'" alt="'+escapeHtml(p.alt)+'" width="'+v.width+'" height="'+v.height+'" loading="lazy" decoding="async"></div><figcaption>'+
  (p.caption?'<span class="publication-image-caption">'+escapeHtml(p.caption)+'</span>':'')+
  '<span class="publication-image-credit">Image: '+escapeHtml(p.credit)+'</span></figcaption></figure>';
}
export function renderPublicInline(data,html){
 const images=publicInlineImages(data);
 ensure(typeof html==='string','Expected rendered article HTML');
 if(!images.length){ensure(!markerPrefix.test(html),'Unexpected public inline marker');return html}
 const fragment=JSDOM.fragment(html);
 let index=0;
 for(const p of [...fragment.children].filter(node=>node.localName==='p')){
  const content=p.childNodes,value=p.textContent;
  if(!markerPrefix.test(value))continue;
  const m=marker.exec(value);
  ensure(content.length===1&&content[0].nodeType===3&&m&&Number(m[1])===index+1&&images[index],'Public inline marker rendering mismatch');
  p.replaceWith(JSDOM.fragment(inlineFigure(images[index++])));
 }
 ensure(index===images.length,'Public inline image rendering count differs from metadata');
 const template=fragment.ownerDocument.createElement('template');
 template.content.append(fragment);
 const result=template.innerHTML;
 ensure(!markerPrefix.test(result),'Unresolved public inline marker in rendered article');
 return result;
}
