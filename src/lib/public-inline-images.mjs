import MarkdownIt from 'markdown-it';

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

const element=(tagName,properties,children=[])=>({type:'element',tagName,properties,children});
const txt=value=>({type:'text',value});
function figureChildren(p){
 const v=p.image;
 return [
  element('div',{className:['publication-image-frame']},[element('img',{src:v.src,alt:p.alt,width:v.width,height:v.height,loading:'lazy',decoding:'async'})]),
  element('figcaption',{},[
   ...(p.caption?[element('span',{className:['publication-image-caption']},[txt(p.caption)])]:[]),
   element('span',{className:['publication-image-credit']},[txt('Image: '+p.credit)])
  ])
 ];
}
// Astro exposes the article's frontmatter to remark plugins. Use HAST text
// nodes rather than constructing raw HTML from editor-supplied metadata.
export function remarkPublicInline(){
 return (tree,file)=>{
  const images=publicInlineImages(file.data.astro?.frontmatter);
  let index=0;
  for(const node of tree.children){
   if(node.type!=='paragraph'||node.children?.length!==1||node.children[0].type!=='text')continue;
   const value=node.children[0].value;
   if(!markerPrefix.test(value))continue;
   const m=marker.exec(value);
   ensure(m&&Number(m[1])===index+1&&images[index],'Public inline marker rendering mismatch');
   node.data={...node.data,hName:'figure',hProperties:{className:['publication-image','article-inline-image']},hChildren:figureChildren(images[index++])};
   node.children=[];
  }
  ensure(index===images.length,'Public inline image rendering count differs from metadata');
 };
}
