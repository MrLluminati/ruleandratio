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
 return refs;
}
export function blockInlineRelease(draft){
 if(hasInlineDraft(draft))invalid('Inline images are private drafts only; legal review and release are not enabled yet');
}
