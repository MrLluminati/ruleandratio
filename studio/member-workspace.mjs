import {memberCSS,memberBrand,memberNav,memberIcon} from './member-theme.mjs';
import MarkdownIt from 'markdown-it';
import {canMember} from './permissions.mjs';
import {billingPanel,requestCancellation,standardCheckoutPage,verifyCheckoutReturn,provisionSubscription} from './billing-sandbox.mjs';
import {formHeaders} from './form-security.mjs';
const md=new MarkdownIt({html:false,linkify:false}).disable('image');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const statement=(db,sql,...params)=>db.prepare(sql).bind(...params);
const first=(db,sql,...params)=>statement(db,sql,...params).first();
const all=async(db,sql,...params)=>(await statement(db,sql,...params).all()).results;
const run=(db,sql,...params)=>statement(db,sql,...params).run();
const validId=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(s);
const roles={'':'Prefer not to say',advocate:'Advocate',student:'Law student',researcher:'Legal researcher',corporate:'Corporate professional',other:'Other'};
// Same topic slugs as src/data/areas.ts; preference storage does not publish or send notifications.
const interests=[["constitutional-law","Constitutional law"],["criminal-law","Criminal law"],["civil-procedure","Civil procedure"],["commercial-law","Commercial law"],["arbitration","Arbitration & ADR"],["msme-law","MSME law"],["property-rera","Property & RERA"],["consumer-protection","Consumer protection"],["corporate-law","Corporate law"],["labour-employment","Labour & employment"],["family-law","Family law"],["taxation","Taxation"],["administrative-law","Administrative law"],["service-law","Service law"],["banking-finance","Banking & finance"],["insolvency","Insolvency & bankruptcy"],["intellectual-property","Intellectual property"],["technology-law","Cyber & technology law"],["environmental-law","Environmental law"],["human-rights","Human rights"],["insurance-law","Insurance law"],["competition-law","Competition law"],["international-law","International law"],["election-law","Election law"],["education-law","Education law"],["health-law","Medical & healthcare law"],["trusts-societies","Trusts & societies"],["legal-ethics","Legal ethics"],["general","General legal studies"]];
const detailFields=[['professionalTitle','professional_title','Professional title / designation',100],['organisation','organisation','Organisation / institution',150],['city','city','City',80],['region','region','State / region',80]];
const clean=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\u0000-\u001f\u007f]/.test(s);
const stamp=n=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(n*1000));
function fail(message,status=400){throw Object.assign(Error(message),{status})}
const headers={'content-type':'text/html; charset=utf-8','cache-control':'no-store, private','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
const avatar=profile=>'<span class="avatar" aria-hidden="true">'+esc((profile?.display_name??'').trim().split(/\s+/u).filter(Boolean).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase()||'RR')+'</span>';
function siteLink(site){try{const u=new URL(site);return u.protocol==='https:'&&u.origin===site&&!u.username&&!u.password?u.origin+'/':null}catch{return null}}
const layout=(title,body,status=200,logoutIssuer,current='',context={})=>{
 const {profile,publicSite}=context,home=siteLink(publicSite);
 const heading='<div class="page-head"><p class="kicker">'+(current==='dashboard'?'Your research desk':current==='library'?'Research workspace':current==='membership'?'Account &amp; billing':current==='profile'?'Account settings':'Member workspace')+'</p><h1>'+esc(title)+'</h1></div>';
 const identity=profile?'<details class="account-menu"><summary class="account-chip" aria-label="Account menu">'+avatar(profile)+'<span class="account-copy"><strong>'+esc(profile.display_name||'Your account')+'</strong></span>'+memberIcon('chevron')+'</summary><div class="account-popover"><div class="account-menu-label">Account settings</div><a href="/account/profile"'+(current==='profile'?' aria-current="page"':'')+'>'+memberIcon('profile')+'<span>My profile</span></a><a href="/account/membership"'+(current==='membership'?' aria-current="page"':'')+'>'+memberIcon('membership')+'<span>Membership &amp; billing</span></a><form method="post" action="/logout"><button type="submit">'+memberIcon('logout')+'<span>Sign out</span></button></form></div></details>':'<span class="private-label">Private workspace</span>';
 const content=status===401?'<main id="main" class="guest">'+memberBrand+'<section class="error-card">'+heading+body+'</section></main>':'<div class="shell"><aside class="sidebar">'+memberBrand+'<div><p class="nav-label">Workspace</p><nav aria-label="Member navigation">'+memberNav(current)+'</nav></div><div class="side-note"><strong>Rule &amp; Ratio</strong>Independent Indian legal research.'+(home?'<a href="'+esc(home)+'">'+memberIcon('external')+'<span>Visit public website</span></a>':'')+'</div></aside><div class="workspace"><header class="topbar"><div class="breadcrumbs"><a href="/account">Member account</a><span aria-hidden="true">/</span><strong>'+esc(current==='library'?'Research library':title)+'</strong></div>'+identity+'</header><main id="main">'+heading+body+'</main><footer class="footer">Rule &amp; Ratio · Private member workspace · Legal research and analysis</footer></div></div>';
 return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+' | Rule &amp; Ratio</title><style>'+memberCSS+'</style></head><body><a class="skip" href="#main">Skip to content</a>'+content+'</body></html>',{status,headers:{...headers,...formHeaders(profile?context.logoutIssuer??logoutIssuer:undefined)}});
};
const cardHeading=(key,title)=>'<div class="card-heading"><span class="card-icon">'+memberIcon(key)+'</span><h2>'+esc(title)+'</h2></div>';
const textLink=(url,label)=>'<a class="text-link" href="'+esc(url)+'">'+esc(label)+'</a>';
const emptyPanel=(key,title,description,action='')=>'<div class="empty-state"><span class="empty-mark">'+memberIcon(key)+'</span><strong>'+esc(title)+'</strong><p>'+esc(description)+'</p>'+action+'</div>';
const membershipCard=(paid,expiry,dashboard=false)=>'<section class="hero-card"><div class="hero-copy"><span class="status-pill">'+(paid?'Premium membership':'Free membership')+'</span><h2>'+(paid?(dashboard?'Your premium research desk':'Premium research enabled'):'Your legal research starts here')+'</h2><p>'+(paid?'Access the premium research library and organise your legal references.':'Explore reviewed legal materials, save useful references and organise your own research library.')+'</p>'+(dashboard?'<div class="hero-actions"><a class="button" href="/account/library">Explore research '+memberIcon('arrow')+'</a><a class="hero-link" href="/account/membership">View membership</a></div>':'')+'</div><div class="hero-side">'+memberIcon(paid?'sparkle':'membership')+'<div><small>Access status</small><strong>'+(paid?'Premium active':'Free access')+'</strong><p>'+(paid?'Until '+esc(stamp(expiry.until)):'No active premium entitlement')+'</p></div></div></section>';
const statCard=(key,label,value,description,url)=>'<a class="stat-card" href="'+esc(url)+'"><div class="stat-top"><span class="stat-title">'+esc(label)+'</span><span class="stat-arrow">'+memberIcon('arrow')+'</span></div><strong>'+esc(value)+'</strong><small>'+esc(description)+'</small></a>';
const actionRow=(key,title,description,url)=>'<a class="action-row" href="'+esc(url)+'"><span class="card-icon">'+memberIcon(key)+'</span><span class="action-copy"><strong>'+esc(title)+'</strong><small>'+esc(description)+'</small></span>'+memberIcon('arrow')+'</a>';

const go=location=>new Response(null,{status:303,headers:{location,'cache-control':'no-store, private','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'}});
const form=(path,body,label)=>'<form method="post" action="'+esc(path)+'">'+body+'<button type="submit">'+esc(label)+'</button></form>';
const hidden=(name,value)=>'<input type="hidden" name="'+esc(name)+'" value="'+esc(value)+'">';
const field=(name,label,value,max)=>'<label>'+esc(label)+'<input name="'+esc(name)+'" maxlength="'+max+'" value="'+esc(value)+'"></label>';
// The caller supplies a verified session hash, never a member ID from the browser.
const active="EXISTS(SELECT 1 FROM member_sessions s JOIN member_profiles m ON m.id=s.member_id WHERE s.token_hash=? AND s.member_id=? AND s.expires_at>? AND m.status='active')";
const entitled="EXISTS(SELECT 1 FROM membership_entitlements e WHERE e.member_id=? AND e.capability='premium-research' AND e.revoked_at IS NULL AND e.valid_from<=? AND e.valid_until>?)";
async function readForm(req){
 if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('sec-fetch-site')==='cross-site')fail('Origin rejected',403);
 if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))fail('Form encoding required',415);
 const reader=req.body?.getReader();if(!reader)fail('Missing form');
 let text='',bytes=0;const decoder=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192){await reader.cancel();fail('Request too large',413)}text+=decoder.decode(value,{stream:true})}
 const f=new URLSearchParams(text+decoder.decode());
 for(const k of new Set(f.keys()))if(f.getAll(k).length!==1)fail('Duplicate form field');
 return f;
}
function publicLink(row,site){
 if(!site||typeof row.public_path!=='string'||!/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/$/.test(row.public_path))return null;
 try{const u=new URL(site);if(u.protocol!=='https:'||u.origin!==site||u.username||u.password)return null;return new URL(row.public_path,u).href}catch{return null}
}
function contentRow(row,site,actions=''){
 const link=row.access_level==='premium'&&validId(row.content_key)?'/account/research/'+row.content_key:publicLink(row,site);
 return '<div class="row catalogue-row"><span class="card-icon">'+memberIcon('book')+'</span><div class="row-copy"><strong>'+(link?'<a href="'+esc(link)+'">'+esc(row.title)+'</a>':esc(row.title))+'</strong><div><span class="kind-label">'+esc(row.kind)+'</span><span class="access-label'+(row.access_level==='premium'?' premium':'')+'">'+(row.access_level==='premium'?'Premium':'Public')+'</span></div></div>'+(actions?'<div class="row-actions">'+actions+'</div>':'')+'</div>';
}
const empty=emptyPanel('bookmark','Nothing saved yet','Save a reviewed publication to return to it later.');
// Same bounded collection and item inventory as the collection pages, scoped
// to the authenticated member. Fetch once per list, not once per publication.
async function collectionChoices(db,id,session){
 const collections=await all(db,'SELECT m.id,m.name,(SELECT COUNT(*) FROM member_collection_items i WHERE i.collection_id=m.id AND i.member_id=m.member_id) AS item_count FROM member_collections m WHERE m.member_id=? AND '+active+' ORDER BY m.name,m.id LIMIT 50',id,...session);
 const items=await all(db,'SELECT i.collection_id,i.content_key FROM member_collection_items i JOIN member_collections m ON m.id=i.collection_id AND m.member_id=i.member_id WHERE i.member_id=? AND '+active+' LIMIT 5000',id,...session);
 const keys=new Set(items.map(i=>i.collection_id+':'+i.content_key));
 return {collections,keys};
}
const defaultFilters={q:'',kind:'all',access:'all'};
const returnFields=(from,filters=defaultFilters,returnCollection='')=>hidden('from',from)+hidden('q',filters.q)+hidden('kind',filters.kind)+hidden('access',filters.access)+hidden('returnCollection',returnCollection);
function bookmarkAction(row,saved,from,filters=defaultFilters,returnCollection=''){
 const label=saved?'Remove bookmark':'Save bookmark';
 return '<form method="post" action="/account/bookmarks" class="bookmark-toggle">'+hidden('key',row.content_key)+hidden('operation',saved?'remove':'add')+returnFields(from,filters,returnCollection)+'<button type="submit" class="bookmark-icon'+(saved?' is-saved':'')+'" aria-label="'+esc('Bookmark '+row.title)+'" aria-pressed="'+(saved?'true':'false')+'" title="'+label+'">'+memberIcon('bookmark')+'</button></form>';
}
function collectionAction(row,choices,from,filters=defaultFilters,returnCollection='',saved=true){
 const states=choices.collections.map(c=>({c,added:choices.keys.has(c.id+':'+row.content_key)}));
 const count=states.filter(s=>s.added).length;
 if(!saved&&!count)return '';
 const menuId='collections-'+crypto.randomUUID();
 const body=hidden('key',row.content_key)+returnFields(from,filters,returnCollection);
 // Each checkbox has a unique field name; readForm still rejects duplicate
 // fields. The snapshot scopes changes to folders actually shown by this menu.
 const snapshot=JSON.stringify(states.map(({c,added})=>[c.id,added?1:0]));
 const options=states.map(({c,added})=>{
  const allowed=added||saved&&c.item_count<100;
  return '<label class="collection-choice"><input type="checkbox" name="member-'+esc(c.id)+'" value="yes"'+(added?' checked':'')+(allowed?'':' disabled')+'><span>'+esc(c.name)+(!added&&c.item_count>=100?' <small>(full)</small>':'')+'</span></label>';
 }).join('');
 const available=states.some(s=>s.added||saved&&s.c.item_count<100);
 const selection=states.length?'<form method="post" action="/account/collections/manage-publication">'+body+hidden('operation','memberships')+hidden('snapshot',snapshot)+'<fieldset class="collection-checklist"><legend class="sr-only">Select collections for this publication</legend>'+options+'</fieldset>'+(available?'<button type="submit" class="collection-save">Save changes</button>':'<p class="muted">No available collection changes.</p>')+'</form>':'<p class="muted collection-empty">No collections yet.</p>';
 const create=saved&&choices.collections.length<50?'<details class="collection-new"><summary class="button secondary-button">'+memberIcon('folder')+' New collection</summary>'+form('/account/collections/manage-publication',body+hidden('operation','create')+'<label>Collection name<input name="name" required maxlength="80" placeholder="Collection name"></label>','Add')+'</details>':saved?'<p class="muted">Collection limit reached (50).</p>':'<p class="muted">Bookmark this publication to add it to another collection.</p>';
 return '<div class="quick-collection"><button type="button" class="button secondary-button collection-trigger" popovertarget="'+menuId+'" aria-label="'+esc('Manage collections for '+row.title)+'" title="Manage collections">'+memberIcon('folder')+'<span>Collections'+(count?' ('+count+')':'')+'</span>'+memberIcon('chevron')+'</button><div popover="auto" id="'+menuId+'" class="quick-collection-panel collection-popover" role="group" aria-label="Manage collections"><div class="collection-popover-head"><strong>Collections</strong><button type="button" class="collection-close" popovertarget="'+menuId+'" popovertargetaction="hide" aria-label="Close collections">×</button></div>'+selection+create+'</div></div>';
}
const collectionFeedback=u=>{const message=new Map([['added','Publication is in your selected collection.'],['removed','Publication removed from the selected collection.'],['created','Collection created and publication added.'],['updated','Collection memberships updated.']]).get(u.searchParams.get('collection'));return message?'<p class="profile-feedback" role="status">'+esc(message)+'</p>':''};
async function listReturn(f,db,id,session){
 const from=f.get('from'),q=f.get('q'),kind=f.get('kind'),access=f.get('access'),cid=f.get('returnCollection');
 if(!['library','bookmarks','dashboard','collection'].includes(from)||!clean(q,120)||!['all','judgment','statute','news','article','research'].includes(kind)||!['all','public','premium'].includes(access)||typeof cid!=='string'||(from!=='library'&&(kind!=='all'||access!=='all'))||(!['library','bookmarks'].includes(from)&&q!=='')||(from==='collection'?!validId(cid):cid!==''))fail('Invalid return context');
 if(from==='collection'&&!await first(db,'SELECT id FROM member_collections WHERE id=? AND member_id=? AND '+active,cid,id,...session))fail('Collection not found',404);
 const path=from==='dashboard'?'/account':from==='collection'?'/account/collections/'+cid:'/account/'+from;
 const params=new URLSearchParams();if(q)params.set('q',q);if(from==='library'){params.set('kind',kind);params.set('access',access)}
 return (feedback)=>{if(feedback)params.set('collection',feedback);return path+(params.size?'?'+params.toString():'')};
}
function collectionItemStatement(db,cid,id,key,now,session){
 return statement(db,'INSERT INTO member_collection_items(collection_id,member_id,content_key,created_at) SELECT ?,?,?,? WHERE '+active+' AND EXISTS(SELECT 1 FROM member_collections WHERE id=? AND member_id=?) AND EXISTS(SELECT 1 FROM member_bookmarks b JOIN member_content_catalog c ON c.content_key=b.content_key WHERE b.member_id=? AND b.content_key=? AND c.status=?) AND (SELECT COUNT(*) FROM member_collection_items WHERE collection_id=? AND member_id=?)<100 ON CONFLICT DO NOTHING',cid,id,key,now,...session,cid,id,id,key,'published',cid,id);
}
async function addCollectionItem(db,cid,id,key,now,session){await collectionItemStatement(db,cid,id,key,now,session).run()}
export async function memberRoute(req,db,actor,sessionHash,now,publicSite,billingEnv=null){
 try{
  if(!canMember(actor,'profile:read',{memberId:actor?.id})||typeof sessionHash!=='string'||!/^[a-f0-9]{64}$/.test(sessionHash))fail('Sign in to continue',401);
  const id=actor.id,session=[sessionHash,id,now],u=new URL(req.url);
  const profile=await first(db,'SELECT display_name,profession FROM member_profiles WHERE id=? AND '+active,id,...session);
  if(!profile)fail('Sign in to continue',401);
  const expiry=await first(db,'SELECT MAX(valid_until) AS until FROM membership_entitlements WHERE member_id=? AND capability=? AND revoked_at IS NULL AND valid_from<=? AND valid_until>? AND '+active,id,'premium-research',now,now,...session);
  const paid=Number.isSafeInteger(expiry?.until);
  const context={profile,paid,publicSite,logoutIssuer:billingEnv?.MEMBER_ISSUER};
  const readRows=async(query,...args)=>all(db,query+' AND '+active,...args,...session);
  const checkout=u.pathname.match(/^\/account\/billing\/checkout\/([a-z0-9-]{1,100})$/);
  if(checkout){
   if(!billingEnv)fail('Checkout unavailable',404);
   if(req.method==='GET'){
    const page=await standardCheckoutPage(billingEnv,id,sessionHash,now,checkout[1]);
    if(!page)fail('Checkout unavailable',404);
    return page;
   }
   if(req.method!=='POST')fail('Method not allowed',405);
   if(!await verifyCheckoutReturn(billingEnv,id,sessionHash,now,checkout[1],await readForm(req)))fail('Payment response could not be verified. Check membership before retrying.',400);
   return go('/account/membership');
  }
  if(req.method==='GET'){
   if(u.pathname==='/account'){
    const counts=await first(db,"SELECT (SELECT COUNT(*) FROM member_bookmarks b JOIN member_content_catalog c ON c.content_key=b.content_key WHERE b.member_id=? AND c.status='published') AS bookmarks,(SELECT COUNT(*) FROM member_collections WHERE member_id=?) AS collections,(SELECT COUNT(*) FROM member_content_catalog WHERE status='published') AS publications WHERE "+active,id,id,...session);
    const recent=await all(db,"SELECT c.* FROM member_bookmarks b JOIN member_content_catalog c ON c.content_key=b.content_key WHERE b.member_id=? AND c.status='published' AND "+active+" ORDER BY b.created_at DESC LIMIT 4",id,...session);
    const folders=await all(db,"SELECT id,name FROM member_collections WHERE member_id=? AND "+active+" ORDER BY created_at DESC LIMIT 4",id,...session);
    const home=siteLink(publicSite);
    const publicSections=home?[['judgments/','Judgments','Court decisions and case analysis','book'],['bare-acts/','Bare acts','Statutes and legal provisions','library'],['news/','Legal news','Developments and legal reporting','news'],['areas-of-law/','Areas of law','Explore by practice area','folder']].map(([url,title,desc,key])=>actionRow(key,title,desc,new URL(url,home).href)).join(''):'';
    const discovery='<section class="research-hero"><div class="research-hero-copy"><p class="state">Research desk</p><h2>What are you researching today?</h2><p>Explore reviewed legal publications or return to your saved references.</p><form class="desk-search" method="get" action="/account/library"><label for="desk-query" class="sr-only">Search member library</label><div class="desk-input">'+memberIcon('search')+'<input id="desk-query" type="search" name="q" maxlength="120" placeholder="Search publications by title"></div><button type="submit">Search</button></form>'+(home?'<a class="hero-link" href="'+esc(new URL('search/',home).href)+'">Search the public website '+memberIcon('external')+'</a>':'')+'</div></section>';
    const folderRows=folders.map(c=>actionRow('folder',c.name,'Research collection','/account/collections/'+c.id)).join('');
    const recentChoices=recent.length?await collectionChoices(db,id,session):null;
    const savedPanel='<section><div class="panel-top"><h2>Recently saved</h2>'+textLink('/account/bookmarks','View all')+'</div>'+(recent.map(r=>contentRow(r,publicSite,bookmarkAction(r,true,'dashboard')+collectionAction(r,recentChoices,'dashboard'))).join('')||emptyPanel('bookmark','Your reading list is empty','Save useful publications while browsing the research library.','<a class="button secondary-button" href="/account/library">Browse publications</a>'))+'</section>';
    const collectionsPanel='<section><div class="panel-top"><h2>My collections</h2>'+textLink('/account/collections','Manage')+'</div>'+(folderRows||emptyPanel('folder','Organise your research','Create collections for cases, subjects or research projects.','<a class="button secondary-button" href="/account/collections">Create collection</a>'))+'</section>';
    return layout('Dashboard',collectionFeedback(u)+discovery+'<div class="dashboard-stats">'+statCard('bookmark','Saved publications',counts?.bookmarks??0,'Your bookmarks','/account/bookmarks')+statCard('folder','Collections',counts?.collections??0,'Your research folders','/account/collections')+statCard('book','Library publications',counts?.publications??0,'Reviewed catalogue','/account/library')+'</div><div class="dashboard-grid">'+savedPanel+collectionsPanel+'</div>'+(publicSections?'<section class="explore-panel"><div class="panel-top"><h2>Explore Rule &amp; Ratio</h2>'+textLink(home,'Visit website')+'</div><div class="explore-grid">'+publicSections+'</div></section>':''),200,undefined,'dashboard',context);
   }
   if(u.pathname==='/account/profile'){
    const details=await first(db,'SELECT m.created_at,m.professional_title,m.organisation,m.city,m.region,m.research_interests_json,v.email,v.verified_at FROM member_profiles m LEFT JOIN member_verified_contacts v ON v.member_id=m.id WHERE m.id=? AND '+active,id,...session);
    if(!details)fail('Sign in to continue',401);
    let topics=[];try{const parsed=JSON.parse(details.research_interests_json);if(Array.isArray(parsed))topics=parsed.filter(v=>interests.some(([k])=>k===v))}catch{}
    const choose='<label>Professional category<select name="profession">'+Object.entries(roles).map(([key,label])=>'<option value="'+esc(key)+'"'+(profile.profession===key?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>';
    const professionalFields=detailFields.map(([name,col,label,max])=>field(name,label,details[col],max)).join('');
    const initials=avatar(profile);
    const summary='<section class="profile-summary"><div class="profile-cover"></div><div class="profile-summary-body">'+initials+'<h2>'+esc(profile.display_name||'Member profile')+'</h2><p>'+esc([profile.profession?roles[profile.profession]:'',details.professional_title,details.organisation].filter(Boolean).join(' · ')||'Add your professional information')+'</p>'+(details.city||details.region?'<div class="profile-location">'+memberIcon('location')+esc([details.city,details.region].filter(Boolean).join(', '))+'</div>':'')+'<dl class="profile-facts"><div><dt>Member since</dt><dd>'+esc(new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(details.created_at*1000)))+'</dd></div><div><dt>Research interests</dt><dd>'+topics.length+' selected</dd></div></dl><p class="muted">Private profile · not visible to other members.</p></div></section>';
    const contact='<section id="identity" class="profile-section"><div class="panel-top"><h2>Account &amp; security</h2></div><p class="muted">Your login identity is managed by our identity provider.</p><div class="identity-row"><span class="card-icon">'+memberIcon('mail')+'</span><div><small>Sign-in email</small><strong>'+esc(details.email||'Unavailable — sign in again to sync')+'</strong>'+(details.email?'<span class="verified-label">'+memberIcon('security')+' Verified at last recorded sign-in</span>':'')+'</div></div><p class="muted">To change or recover your password, use the identity provider’s sign-in and recovery process. Your email cannot be edited through this profile.</p>'+textLink('/account/membership','Manage membership & billing')+'</section>';
    const personal='<section id="professional" class="profile-section"><div class="panel-top"><h2>Personal &amp; professional details</h2><span class="result-count">Optional</span></div><p class="muted">Tell us about your professional background. These details are self-described, not verified credentials.</p>'+form('/account/profile','<div class="profile-fields">'+field('displayName','Display name',profile.display_name,100)+choose+professionalFields+'</div>','Save profile')+'</section>';
    const topicFields=interests.map(([key,label])=>'<label class="interest-choice"><input type="checkbox" name="interest-'+esc(key)+'" value="yes"'+(topics.includes(key)?' checked':'')+'><span>'+esc(label)+'</span></label>').join('');
    const preferences='<section id="preferences" class="profile-section"><div class="panel-top"><h2>Research interests</h2><span class="result-count">'+topics.length+' selected</span></div><p class="muted">Choose topics relevant to your practice or studies. These preferences are saved for future personalisation; they do not activate alerts or recommendations yet.</p>'+form('/account/profile/preferences','<div class="interest-grid">'+topicFields+'</div>','Save research interests')+'</section>';
    const feedback=u.searchParams.get('saved')==='profile'?'<p class="profile-feedback" role="status">Profile saved.</p>':u.searchParams.get('saved')==='interests'?'<p class="profile-feedback" role="status">Research interests saved.</p>':'';
    return layout('My profile','<p class="lede">Manage your private professional profile, research preferences and sign-in information.</p>'+feedback+'<div class="profile-layout"><aside class="profile-side">'+summary+'<section class="profile-jump"><h2>Settings</h2><nav aria-label="Profile sections"><a href="#professional">Personal &amp; professional</a><a href="#preferences">Research interests</a><a href="#identity">Account &amp; security</a></nav></section></aside><div class="profile-main">'+personal+preferences+contact+'</div></div>',200,undefined,'profile',context);
   }
   if(u.pathname==='/account/membership'){
     const panel=billingEnv?await billingPanel(billingEnv,id,sessionHash,now):'';
     return layout('My membership','<p class="lede">Manage your access, subscription and payment history.</p>'+membershipCard(paid,expiry)+'<div class="membership-layout">'+panel+'</div><section><h2>About your access</h2><p class="muted">'+(panel?'Access updates after a verified payment event. Payment authorisation alone does not grant premium access. Refresh the membership page after checkout.':'Subscription management is currently unavailable. This status does not certify payment or recurring subscription terms.')+'</p></section>',200,undefined,'membership',context);
    }
   if(u.pathname==='/account/library'){
    const q=(u.searchParams.get('q')??'').trim().slice(0,120);
    const filter=u.searchParams.get('access')??'all',access=['all','public','premium'].includes(filter)?filter:'all';
    const kindFilter=u.searchParams.get('kind')??'all',kinds=[['all','All types'],['judgment','Judgments'],['statute','Statutes'],['news','News'],['article','Articles'],['research','Research']],kind=kinds.some(([v])=>v===kindFilter)?kindFilter:'all';
    const catalogue=await all(db,"SELECT c.content_key,c.title,c.kind,c.access_level,c.public_path,EXISTS(SELECT 1 FROM member_bookmarks b WHERE b.member_id=? AND b.content_key=c.content_key) AS saved FROM member_content_catalog c WHERE c.status=? AND "+active+" AND (?='' OR instr(lower(c.title),lower(?))>0) AND (?='all' OR c.access_level=?) AND (?='all' OR c.kind=?) ORDER BY c.title,c.content_key LIMIT 100",id,'published',...session,q,q,access,access,kind,kind);
    const choices=catalogue.length?await collectionChoices(db,id,session):null;
    const browse=catalogue.map(c=>contentRow(c,publicSite,bookmarkAction(c,!!c.saved,'library',{q,kind,access})+collectionAction(c,choices,'library',{q,kind,access},'',!!c.saved))).join('');
    const search='<form class="search-bar library-search" method="get" action="/account/library"><label>Search publications<input name="q" type="search" maxlength="120" value="'+esc(q)+'" placeholder="Search by title"></label><label>Publication type<select name="kind">'+kinds.map(([v,t])=>'<option value="'+v+'"'+(v===kind?' selected':'')+'>'+t+'</option>').join('')+'</select></label><label>Access<select name="access">'+[['all','All access'],['public','Public'],['premium','Premium']].map(([v,t])=>'<option value="'+v+'"'+(v===access?' selected':'')+'>'+t+'</option>').join('')+'</select></label><button type="submit">Search library</button></form>';
    const filtered=q||access!=='all'||kind!=='all';
    return layout('Research library','<p class="lede">Discover reviewed judgments, statutes, articles and legal research.</p>'+collectionFeedback(u)+'<section class="library-filter"><div class="panel-top"><h2>Explore publications</h2>'+(filtered?textLink('/account/library','Clear filters'):'')+'</div>'+search+'</section><section class="publication-list"><div class="panel-top"><h2>Publications</h2><span class="result-count">'+catalogue.length+' result'+(catalogue.length===1?'':'s')+(catalogue.length===100?' · first 100':'')+'</span></div>'+(browse||emptyPanel('search',filtered?'No matching publications':'No publications yet',filtered?'Try a different title or filter.':'Reviewed publications will appear here as they are added to the catalogue.'))+'</section>',200,undefined,'library',context);
   }
   if(u.pathname==='/account/bookmarks'){
    const q=(u.searchParams.get('q')??'').trim().slice(0,120);
    const bookmarks=await all(db,"SELECT c.* FROM member_bookmarks b JOIN member_content_catalog c ON c.content_key=b.content_key WHERE b.member_id=? AND c.status=? AND "+active+" AND (?='' OR instr(lower(c.title),lower(?))>0) ORDER BY b.created_at DESC,c.content_key LIMIT 500",id,'published',...session,q,q);
    const choices=bookmarks.length?await collectionChoices(db,id,session):null;
    const saved=bookmarks.map(b=>contentRow(b,publicSite,bookmarkAction(b,true,'bookmarks',{q,kind:'all',access:'all'})+collectionAction(b,choices,'bookmarks',{q,kind:'all',access:'all'}))).join('');
    return layout('Bookmarks','<p class="lede">Your personal reading list. Return to saved publications whenever you need them.</p>'+collectionFeedback(u)+'<section class="library-filter"><div class="panel-top"><h2>Find saved publications</h2>'+textLink('/account/library','Browse library')+'</div><form class="search-bar bookmark-search" method="get" action="/account/bookmarks"><label>Search bookmarks<input name="q" type="search" maxlength="120" value="'+esc(q)+'" placeholder="Search saved titles"></label><button type="submit">Search</button></form></section><section class="publication-list"><div class="panel-top"><h2>Saved publications</h2><span class="result-count">'+bookmarks.length+' '+(bookmarks.length===1?'publication':'publications')+'</span></div>'+(saved||emptyPanel('bookmark',q?'No matching bookmarks':'Your reading list is empty',q?'Try another title.':'Save useful publications from the research library.','<a class="button secondary-button" href="'+(q?'/account/bookmarks':'/account/library')+'">'+(q?'Clear search':'Browse library')+'</a>'))+'</section>',200,undefined,'bookmarks',context);
   }
   if(u.pathname==='/account/collections'){
    const collections=await all(db,"SELECT m.id,m.name,m.created_at,(SELECT COUNT(*) FROM member_collection_items i JOIN member_content_catalog c ON c.content_key=i.content_key WHERE i.collection_id=m.id AND i.member_id=m.member_id AND c.status='published') AS items FROM member_collections m WHERE m.member_id=? AND "+active+" ORDER BY m.created_at DESC,m.id LIMIT 50",id,...session);
    const groups=collections.map(c=>'<a class="folder-tile" href="/account/collections/'+esc(c.id)+'"><span class="folder-symbol">'+memberIcon('folder')+'</span><h3>'+esc(c.name)+'</h3><span class="folder-meta">'+esc(c.items)+' '+(c.items===1?'publication':'publications')+'</span><span class="folder-open">Open collection '+memberIcon('arrow')+'</span></a>').join('');
    const create='<details class="create-collection"><summary class="button">'+memberIcon('folder')+' New collection</summary><div class="create-panel">'+form('/account/collections',field('name','Collection name','',80),'Create collection')+'</div></details>';
    return layout('Collections','<p class="lede">Organise saved legal materials into folders for cases, subjects and research projects.</p><section class="collections-panel"><div class="panel-top"><div><h2>My collections</h2><span class="result-count">'+collections.length+' of 50 collections</span></div>'+create+'</div>'+(groups?'<div class="folder-grid">'+groups+'</div>':emptyPanel('folder','No collections yet','Create a collection, then add publications from your bookmarks.'))+'</section>',200,undefined,'collections',context);
   }
   const collection=u.pathname.match(/^\/account\/collections\/([a-z0-9-]{1,100})$/);
   if(collection){
    const c=await first(db,'SELECT id,name FROM member_collections WHERE id=? AND member_id=? AND '+active,collection[1],id,...session);
    if(!c)fail('Collection not found',404);
    const items=await all(db,'SELECT c.* FROM member_collection_items i JOIN member_content_catalog c ON c.content_key=i.content_key WHERE i.collection_id=? AND i.member_id=? AND c.status=? AND '+active+' ORDER BY i.created_at DESC LIMIT 100',c.id,id,'published',...session);
    const bookmarks=await all(db,'SELECT c.content_key,c.title FROM member_bookmarks b JOIN member_content_catalog c ON c.content_key=b.content_key WHERE b.member_id=? AND c.status=? AND '+active+' ORDER BY c.title LIMIT 500',id,'published',...session);
    const itemChoices=items.length?await collectionChoices(db,id,session):null;
    const bookmarkedKeys=new Set(bookmarks.map(b=>b.content_key));
    const itemKeys=new Set(items.map(b=>b.content_key));
    const options=bookmarks.filter(b=>!itemKeys.has(b.content_key)).map(b=>'<option value="'+esc(b.content_key)+'">'+esc(b.title)+'</option>').join('');
    const add=options?form('/account/collections/'+c.id,hidden('operation','add')+'<label>Saved publication<select name="key">'+options+'</select></label>','Add to collection'):'<p class="muted">No additional bookmarks to add. <a href="/account/bookmarks">View bookmarks</a>.</p>';
    return layout(c.name,'<p>'+textLink('/account/collections','Back to collections')+'</p>'+collectionFeedback(u)+'<div class="collection-detail"><section><div class="panel-top"><h2>Publications</h2><span class="result-count">'+items.length+' saved</span></div>'+(items.map(b=>contentRow(b,publicSite,bookmarkAction(b,bookmarkedKeys.has(b.content_key),'collection',defaultFilters,c.id)+collectionAction(b,itemChoices,'collection',defaultFilters,c.id,bookmarkedKeys.has(b.content_key)))).join('')||emptyPanel('folder','This collection is empty','Add a saved publication using the controls beside this list.'))+'</section><div><section><h2>Add publication</h2>'+add+'</section><section><h2>Collection settings</h2>'+form('/account/collections/'+c.id,hidden('operation','rename')+field('name','Collection name',c.name,80),'Rename')+'<details class="delete-settings"><summary>Delete collection</summary>'+form('/account/collections/'+c.id,hidden('operation','delete')+'<label><input type="checkbox" name="confirm" value="yes"> Confirm deletion of this collection</label>','Delete collection')+'</details></section></div></div>',200,undefined,'collections',context);
   }
   const research=u.pathname.match(/^\/account\/research\/([a-z0-9-]{1,100})$/);
   if(research){
    // The private body is selected only when all authorization predicates are true in the same statement.
    const r=await first(db,'SELECT c.title,p.body_markdown FROM member_content_catalog c JOIN member_premium_content p ON p.content_key=c.content_key WHERE c.content_key=? AND c.status=? AND c.access_level=? AND '+active+' AND '+entitled,research[1],'published','premium',...session,id,now,now);
    if(!r)fail('Research unavailable or premium access required',403);
    return layout(r.title,'<p class="state">Private premium research</p><article class="proof">'+md.render(r.body_markdown)+'</article><p class="muted reader-note">Private research · verify current law and original authorities before relying on this publication.</p>',200,undefined,'library',context);
   }
   fail('Not found',404);
  }
  if(req.method!=='POST')fail('Method not allowed',405);
  const f=await readForm(req);
  if(u.pathname==='/account/billing/subscribe'){
   if(!billingEnv)fail('Subscription creation unavailable',404);
   const provision=await provisionSubscription(billingEnv,id,sessionHash,now,f);
   if(!provision.location)fail(provision.message,provision.status);
   return go(provision.location);
  }
  if(u.pathname==='/account/billing/cancel'){
   if(!billingEnv||!await requestCancellation(billingEnv,id,sessionHash,now,f))fail('Cancellation request unavailable or invalid',404);
   return go('/account/membership');
  }
  // Explicit field sets prevent role/entitlement injection and cross-account ID substitution.
  const fields=(...allowed)=>{if([...f.keys()].some(k=>!allowed.includes(k)))fail('Unexpected form field')};
  if(u.pathname==='/account/profile'){
   fields('displayName','profession',...detailFields.map(([name])=>name));
   if(!canMember(actor,'profile:update',{memberId:id})||!clean(f.get('displayName'),100)||!Object.hasOwn(roles,f.get('profession')))fail('Invalid profile');
   // Preserve omitted optional fields for clients using the earlier basic-profile form.
   const updates=detailFields.filter(([name])=>f.has(name));
   if(updates.some(([name,,,max])=>!clean(f.get(name),max)))fail('Invalid professional details');
   await run(db,'UPDATE member_profiles SET display_name=?,profession=?'+updates.map(([,col])=>','+col+'=?').join('')+' WHERE id=? AND '+active,f.get('displayName').trim(),f.get('profession'),...updates.map(([name])=>f.get(name).trim()),id,...session);
   return go('/account/profile?saved=profile');
  }
  if(u.pathname==='/account/profile/preferences'){
   const keys=interests.map(([key])=>'interest-'+key);
   fields(...keys);
   if(!canMember(actor,'profile:update',{memberId:id})||[...f.values()].some(v=>v!=='yes'))fail('Invalid research preferences');
   const selected=interests.filter(([key])=>f.has('interest-'+key)).map(([key])=>key);
   await run(db,'UPDATE member_profiles SET research_interests_json=? WHERE id=? AND '+active,JSON.stringify(selected),id,...session);
   return go('/account/profile?saved=interests#preferences');
  }
  if(u.pathname==='/account/bookmarks'){
   fields('key','operation','from','q','kind','access','returnCollection');const key=f.get('key'),op=f.get('operation');
   const destination=f.has('from')?await listReturn(f,db,id,session):null;
   if(!destination&&[...f.keys()].some(k=>!['key','operation'].includes(k)))fail('Invalid bookmark return context');
   if(!canMember(actor,'bookmark:manage',{memberId:id})||!validId(key)||!['add','remove'].includes(op))fail('Invalid bookmark');
   if(op==='add')await run(db,'INSERT INTO member_bookmarks(member_id,content_key,created_at) SELECT ?,?,? WHERE '+active+' AND EXISTS(SELECT 1 FROM member_content_catalog WHERE content_key=? AND status=?) AND (SELECT COUNT(*) FROM member_bookmarks WHERE member_id=?)<500 ON CONFLICT DO NOTHING',id,key,now,...session,key,'published',id);
   else await run(db,'DELETE FROM member_bookmarks WHERE member_id=? AND content_key=? AND '+active,id,key,...session);
   if(destination&&op==='add'&&!await first(db,'SELECT b.content_key FROM member_bookmarks b JOIN member_content_catalog c ON c.content_key=b.content_key WHERE b.member_id=? AND b.content_key=? AND c.status=? AND '+active,id,key,'published',...session))fail('Publication could not be bookmarked. Check your bookmark capacity.',409);
   return go(destination?destination():op==='add'?'/account/library':'/account/bookmarks');
  }
  if(u.pathname==='/account/collections/manage-publication'&&f.get('operation')==='memberships'){
   const key=f.get('key'),destination=await listReturn(f,db,id,session);
   if(!canMember(actor,'bookmark:manage',{memberId:id})||!validId(key))fail('Invalid collection request');
   let snapshot;try{snapshot=JSON.parse(f.get('snapshot')??'')}catch{fail('Invalid collection selection')}
   if(!Array.isArray(snapshot)||snapshot.length<1||snapshot.length>50||snapshot.some(x=>!Array.isArray(x)||x.length!==2||!validId(x[0])||![0,1].includes(x[1]))||new Set(snapshot.map(x=>x[0])).size!==snapshot.length)fail('Invalid collection selection');
   fields('key','from','q','kind','access','returnCollection','operation','snapshot',...snapshot.map(([cid])=>'member-'+cid));
   const desired=snapshot.map(([cid,before])=>{
    const field='member-'+cid;
    if(f.has(field)&&f.get(field)!=='yes')fail('Invalid collection selection');
    return {id:cid,before,after:f.has(field)?1:0};
   });
   const choices=await collectionChoices(db,id,session),owned=new Set(choices.collections.map(c=>c.id));
   if(desired.some(d=>!owned.has(d.id)))fail('Collection not found',404);
   // Guard the whole snapshot inside the same D1 transaction as the writes.
   // A stale membership, unavailable bookmark, withdrawn article, invalid owner,
   // full destination or expired session aborts the entire batch, not just one row.
   // SQLite CASE evaluates only the selected branch; invalid JSON raises a
   // statement error so D1 rolls back before any membership change can commit.
   const guard=statement(db,`WITH desired AS (SELECT json_extract(value,'$.id') AS cid,json_extract(value,'$.before') AS was,json_extract(value,'$.after') AS want FROM json_each(?))
    SELECT CASE WHEN `+active+` AND EXISTS(SELECT 1 FROM member_content_catalog WHERE content_key=? AND status='published')
    AND NOT EXISTS(SELECT 1 FROM desired d WHERE
     NOT EXISTS(SELECT 1 FROM member_collections m WHERE m.id=d.cid AND m.member_id=?)
     OR d.was<>EXISTS(SELECT 1 FROM member_collection_items i WHERE i.collection_id=d.cid AND i.member_id=? AND i.content_key=?)
     OR (d.want=1 AND d.was=0 AND ((SELECT COUNT(*) FROM member_collection_items i WHERE i.collection_id=d.cid AND i.member_id=?)>=100
      OR NOT EXISTS(SELECT 1 FROM member_bookmarks b WHERE b.member_id=? AND b.content_key=?))))
    THEN 1 ELSE json('invalid') END AS verified`,JSON.stringify(desired),...session,key,id,id,key,id,id,key);
   const changes=desired.filter(d=>d.before!==d.after);
   const operations=changes.map(d=>d.after?collectionItemStatement(db,d.id,id,key,now,session):statement(db,'DELETE FROM member_collection_items WHERE collection_id=? AND member_id=? AND content_key=? AND '+active,d.id,id,key,...session));
   try{await db.batch([guard,...operations])}catch{fail('Collection selection changed or is unavailable. Reopen the menu and try again.',409)}
   const after=await collectionChoices(db,id,session);
   if(desired.some(d=>after.keys.has(d.id+':'+key)!==Boolean(d.after)))fail('Collection changes could not be confirmed. Reopen the menu before retrying.',409);
   return go(destination('updated'));
  }
  if(u.pathname==='/account/collections/manage-publication'){
   fields('key','from','q','kind','access','returnCollection','operation','selection','name');
   const key=f.get('key'),op=f.get('operation'),destination=await listReturn(f,db,id,session);
   if(!canMember(actor,'bookmark:manage',{memberId:id})||!validId(key)||!['change','create'].includes(op))fail('Invalid collection request');
   const owned=cid=>first(db,'SELECT id FROM member_collections WHERE id=? AND member_id=? AND '+active,cid,id,...session);
   const membership=cid=>first(db,"SELECT i.content_key FROM member_collection_items i JOIN member_content_catalog c ON c.content_key=i.content_key WHERE i.collection_id=? AND i.member_id=? AND i.content_key=? AND c.status='published' AND "+active,cid,id,key,...session);
   if(op==='create'){
    const n=f.get('name');
    if(f.has('selection')||!clean(n,80)||!n.trim())fail('Enter a valid collection name');
    const cid=crypto.randomUUID();
    // D1 batch is transactional. If the name already exists, the cap is
    // reached, or the bookmark is unavailable, neither row is inserted.
    await db.batch([
     statement(db,'INSERT INTO member_collections(id,member_id,name,created_at) SELECT ?,?,?,? WHERE '+active+' AND EXISTS(SELECT 1 FROM member_bookmarks b JOIN member_content_catalog c ON c.content_key=b.content_key WHERE b.member_id=? AND b.content_key=? AND c.status=?) AND (SELECT COUNT(*) FROM member_collections WHERE member_id=?)<50 ON CONFLICT(member_id,name) DO NOTHING',cid,id,n.trim(),now,...session,id,key,'published',id),
     collectionItemStatement(db,cid,id,key,now,session)
    ]);
    if(!await membership(cid))fail('Collection could not be created and filled. Check the name, bookmark and collection limit.',409);
    return go(destination('created'));
   }
   const choice=f.get('selection'),match=typeof choice==='string'&&choice.match(/^(add|remove):([a-z0-9][a-z0-9-]{0,99})$/);
   if(f.has('name')||!match)fail('Choose a valid collection action');
   const [,action,cid]=match;
   if(!await owned(cid))fail('Collection not found',404);
   if(action==='add'){
    await addCollectionItem(db,cid,id,key,now,session);
    if(!await membership(cid))fail('Publication could not be added. Check your bookmark and collection capacity.',409);
    return go(destination('added'));
   }
   await run(db,'DELETE FROM member_collection_items WHERE collection_id=? AND member_id=? AND content_key=? AND '+active,cid,id,key,...session);
   if(await membership(cid))fail('Publication could not be removed.',409);
   return go(destination('removed'));
  }
  if(u.pathname==='/account/collections/add-publication'){
   fields('collectionId','key','from','q','kind','access');
   const cid=f.get('collectionId'),key=f.get('key'),from=f.get('from'),q=f.get('q'),kind=f.get('kind'),access=f.get('access');
   if(!canMember(actor,'bookmark:manage',{memberId:id})||!validId(cid)||!validId(key)||!['library','bookmarks'].includes(from)||!clean(q,120)||!['all','judgment','statute','news','article','research'].includes(kind)||!['all','public','premium'].includes(access)||(from==='bookmarks'&&(kind!=='all'||access!=='all')))fail('Invalid collection request');
   if(!await first(db,'SELECT id FROM member_collections WHERE id=? AND member_id=? AND '+active,cid,id,...session))fail('Collection not found',404);
   await addCollectionItem(db,cid,id,key,now,session);
   const saved=await first(db,"SELECT i.content_key FROM member_collection_items i JOIN member_collections m ON m.id=i.collection_id AND m.member_id=i.member_id JOIN member_bookmarks b ON b.content_key=i.content_key AND b.member_id=i.member_id JOIN member_content_catalog c ON c.content_key=i.content_key WHERE i.collection_id=? AND i.member_id=? AND i.content_key=? AND c.status='published' AND "+active,cid,id,key,...session);
   if(!saved)fail('Publication could not be added. Check your bookmark and collection capacity.',409);
   const params=new URLSearchParams();
   if(q)params.set('q',q);
   if(from==='library'){params.set('kind',kind);params.set('access',access)}
   params.set('collection','added');
   return go('/account/'+from+'?'+params.toString());
  }
  const name=()=>{const n=f.get('name');if(!clean(n,80)||!n.trim())fail('Enter a valid collection name');return n.trim()};
  if(u.pathname==='/account/collections'){
   fields('name');
   await run(db,'INSERT INTO member_collections(id,member_id,name,created_at) SELECT ?,?,?,? WHERE '+active+' AND (SELECT COUNT(*) FROM member_collections WHERE member_id=?)<50 ON CONFLICT DO NOTHING',crypto.randomUUID(),id,name(),now,...session,id);
   return go('/account/collections');
  }
  const collection=u.pathname.match(/^\/account\/collections\/([a-z0-9-]{1,100})$/);
  if(collection){
   const cid=collection[1],op=f.get('operation'),owned=await first(db,'SELECT id FROM member_collections WHERE id=? AND member_id=? AND '+active,cid,id,...session);
   if(!owned)fail('Collection not found',404);
   if(op==='rename'){fields('operation','name');await run(db,'UPDATE OR IGNORE member_collections SET name=? WHERE id=? AND member_id=? AND '+active,name(),cid,id,...session)}
   else if(op==='delete'){fields('operation','confirm');if(f.get('confirm')!=='yes')fail('Confirm deletion');await run(db,'DELETE FROM member_collections WHERE id=? AND member_id=? AND '+active,cid,id,...session);return go('/account/collections')}
   else if(op==='add'||op==='remove'){
    fields('operation','key');const key=f.get('key');if(!validId(key))fail('Invalid content key');
    if(op==='add')await addCollectionItem(db,cid,id,key,now,session);
    else await run(db,'DELETE FROM member_collection_items WHERE collection_id=? AND member_id=? AND content_key=? AND '+active,cid,id,key,...session);
   }else fail('Invalid operation');
   return go('/account/collections/'+cid);
  }
  fail('Not found',404);
 }catch(e){return layout('Request not completed','<p>'+esc(e.status?e.message:'The account service could not complete the request.')+'</p><a href="'+(e.status===401?'/login':'/account')+'">'+(e.status===401?'Sign in':'Return to dashboard')+'</a>',e.status??503)}
}
