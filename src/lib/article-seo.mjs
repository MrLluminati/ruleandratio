// Shared rules for reviewed, revision-bound article SEO. Canonical identity stays route-derived.
export const seoTextLimits={title:120,description:320,focusKeyword:120,socialTitle:150,socialDescription:320};
export function validArticleSeo(value){
 if(value===undefined)return true;
 if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return false;
 return Object.entries(value).every(([key,v])=>key==='noindex'?typeof v==='boolean':Object.hasOwn(seoTextLimits,key)&&typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=seoTextLimits[key]&&!/[\u0000-\u001f\u007f]/u.test(v));
}
export function resolveArticleSeo(title,description,seo){
 const pageTitle=(seo?.title??title)+' | Rule & Ratio';
 const metaDescription=seo?.description??description;
 return {pageTitle,metaDescription,socialTitle:seo?.socialTitle??pageTitle,socialDescription:seo?.socialDescription??metaDescription,noindex:seo?.noindex===true};
}

// Date-only review records are represented as UTC midnight by the content schema.
// Preserve day precision rather than inventing a publication timestamp. A recorded
// non-midnight instant retains its timezone-qualified ISO representation.
export function articleMetadataDate(date){
 const iso=date.toISOString();
 return iso.endsWith('T00:00:00.000Z')?iso.slice(0,10):iso;
}
