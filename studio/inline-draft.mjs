import MarkdownIt from 'markdown-it';
const parser=new MarkdownIt({html:false,linkify:false}).disable('image');
// Private editor marker format only; never a public image URL or release schema.
export const INLINE_LIMIT=8;
const refPattern=/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}):([1-9][0-9]{0,8})$/;
export const inlineMarkerPrefix=/rr-inline-image:/i;
export function hasInlineDraft(draft){
 return inlineMarkerPrefix.test(draft?.body??'')||draft?.data?.inlineMedia!==undefined||draft?.data?.inlineImages!==undefined;
}
function invalid(message){throw Object.assign(Error(message),{status:422})}
export function parseInlineDraft(body){
 const lines=body.replace(/\r\n?/g,'\n').split('\n'),refs=[];
 for(let i=0;i<lines.length;i++){
  if(!inlineMarkerPrefix.test(lines[i]))continue;
  const match=lines[i].match(/^\[\[rr-inline-image:([^\]]+)\]\]$/),ref=match&&refPattern.exec(match[1]);
  if(!ref||(i>0&&lines[i-1].trim())||(i+1<lines.length&&lines[i+1].trim()))invalid('Inline image must be a standalone private editor block');
  refs.push({id:ref[1],version:Number(ref[2]),key:match[1]});
  if(refs.length>INLINE_LIMIT)invalid('At most eight inline images are supported in a draft');
 }
 const tokens=parser.parse(body,{});
 const actual=tokens.filter((t,i)=>t.type==='inline'&&tokens[i-1]?.type==='paragraph_open'&&tokens[i-1].level===0&&tokens[i+1]?.type==='paragraph_close'&&inlineMarkerPrefix.test(t.content)).map(t=>t.content);
 if(actual.length!==refs.length||actual.some((value,i)=>value!=='[[rr-inline-image:'+refs[i].key+']]'))invalid('Inline image must be a top-level paragraph outside code or other formatting');
 return refs;
}
export function blockInlineRelease(draft){
 if(hasInlineDraft(draft))invalid('Inline image release is disabled; private editorial approval is not publication');
}

export const uniqueInlineRefs=refs=>[...new Map(refs.map(r=>[r.key,r])).values()];
export function validateInlineBinding(refs,binding){
 if(binding===undefined)return false; // legacy 4C.6a draft, resave before review
 const unique=uniqueInlineRefs(refs);
 if(!Array.isArray(binding)||!unique.length||binding.length!==unique.length||binding.some((r,i)=>!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).length!==3||!['id','sha256','version'].every(k=>Object.hasOwn(r,k))||r.id!==unique[i].id||r.version!==unique[i].version||typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256)))invalid('Invalid revision-bound inline image metadata');
 return true;
}
export function renderInlineDraft(body,md,render){
 const refs=parseInlineDraft(body),tokens=md.parse(body,{});let index=0;
 for(let i=0;i<tokens.length-2;i++){
  const t=tokens[i+1],ref=refs[index];
  if(ref&&tokens[i].type==='paragraph_open'&&tokens[i].level===0&&t?.type==='inline'&&t.content==='[[rr-inline-image:'+ref.key+']]'&&tokens[i+2].type==='paragraph_close'){
   tokens[i].type='html_block';tokens[i].content=render(ref,index)+'\n';tokens.splice(i+1,2);index++;
  }
 }
 if(index!==refs.length)invalid('Inline image rendering mismatch');
 return md.renderer.render(tokens,md.options,{});
}
export function inlineEvidence(assets,form){
 return assets.map((asset,i)=>{
  const note=form.get('inline-note-'+i);
  if(form.get('inline-confirm-'+i)!=='yes'||typeof note!=='string'||!note.trim()||note.length>4000)invalid('Explicit inline image verification and evidence required for image '+(i+1));
  const {id,sha256,version,title,alt_text,caption,credit,rights_note,mime,bytes,width,height}=asset;
  return {occurrence:i+1,id,sha256,version,title,alt:alt_text,caption,credit,rights:rights_note,mime,bytes,width,height,note};
 });
}
