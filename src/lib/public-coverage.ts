import {publishedArticles} from './publications';
import {publishedStatutes} from './statutes';
import {publicationTypes} from '../data/publication';
import {sections} from '../data/sections';
import {areas} from '../data/areas';

// Public presentation uses the same reviewed/non-draft collections as route
// generation. A noindex article is still published; its own robots policy is
// unchanged. This is presentation, never authentication or publication approval.
export async function publicCoverage(){
 const entries=await publishedArticles();
 const acts=publishedStatutes();
 const sectionCounts=new Map<string,number>();
 const areaCounts=new Map<string,number>();
 for(const entry of entries){
  const slug=publicationTypes[entry.data.type].section;
  sectionCounts.set(slug,(sectionCounts.get(slug)??0)+1);
  for(const area of new Set(entry.data.areas))areaCounts.set(area,(areaCounts.get(area)??0)+1);
 }
 for(const act of acts){
  sectionCounts.set('bare-acts',(sectionCounts.get('bare-acts')??0)+1);
  for(const area of new Set(act.areas))areaCounts.set(area,(areaCounts.get(area)??0)+1);
 }
 const hasSection=(slug:string)=>slug==='tools'||(slug==='areas-of-law'?entries.length+acts.length>0:(sectionCounts.get(slug)??0)>0);
 const hasArea=(slug:string)=>(areaCounts.get(slug)??0)>0;
 return {entries,acts,hasSection,hasArea,
  activeSections:sections.filter(s=>hasSection(s.slug)),
  plannedSections:sections.filter(s=>s.slug!=='journal'&&!hasSection(s.slug)),
  activeAreas:areas.filter(a=>hasArea(a.slug)),
  plannedAreas:areas.filter(a=>!hasArea(a.slug)),
 };
}
