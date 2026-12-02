import {publishedArticles,articlePath} from '../lib/publications';
export const prerender=true;
export async function GET(){
 const entries=(await publishedArticles()).filter(e=>!e.data.seo?.noindex);
 return new Response(JSON.stringify({schema:'rr.seo-catalogue.v1',truncated:entries.length>1000,articles:entries.slice(0,1000).map(e=>({path:articlePath(e),title:e.data.title,areas:e.data.areas}))}),{headers:{'Content-Type':'application/json; charset=utf-8'}});
}
