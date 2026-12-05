import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright';
import {makeWorker} from '../studio/auth-worker.mjs';
import {editorialRoute} from '../studio/editorial-workspace.mjs';

if(process.env.RR_TEST_BROWSER!=='1'&&!process.argv.includes('--run')){
 console.log('Studio browser tests skipped (opt in with npm run test:studio:browser).');
 process.exit(0);
}
const tmp=mkdtempSync(join(tmpdir(),'rr-browser-'));
const sql=new DatabaseSync(':memory:');
const servers=[];
let browser;
const now=1700000000;
const token='a'.repeat(64);
const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
let site,issuer,workspace='false',providerCalls=0,postOrigin,providerReferrer;
try{
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(tmp,'key.pem'),'-out',join(tmp,'cert.pem'),'-days','1','-subj','/CN=localhost'],{stdio:'ignore'});
 const tls={key:readFileSync(join(tmp,'key.pem')),cert:readFileSync(join(tmp,'cert.pem'))};
 const listen=async handler=>{
  const server=createServer(tls,handler);servers.push(server);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  return 'https://127.0.0.1:'+server.address().port;
 };
 for(const name of ['0001_identity_and_editorial.sql','0002_authentication.sql','0003_editorial_workspace.sql','0004_editorial_generation.sql','0005_member_workspace.sql','0006_billing_sandbox.sql','0007_current_review.sql','0008_member_verified_email.sql','0013_member_profile_details.sql','0014_publication_release_contract.sql','0015_staff_profile_details.sql','0018_staff_media_library.sql','0019_staff_media_upload_lock.sql','0020_staff_media_metadata.sql'])sql.exec(readFileSync(new URL('../studio/migrations/'+name,import.meta.url),'utf8'));
 const DB={prepare(query){return {bind(...args){return {first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>sql.prepare(query).run(...args)}}}},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 sql.prepare('INSERT INTO member_profiles(id,issuer,subject,created_at) VALUES (?,?,?,?)').run('m','synthetic','synthetic',now);
 const createSession=()=>sql.prepare('INSERT INTO member_sessions(token_hash,member_id,created_at,expires_at) VALUES (?,?,?,?)').run(hash,'m',now,now+600);
 const worker=makeWorker({clock:()=>now,diagnostic:()=>{}});
 // Both HTTPS origins are loopback-only, with a disposable certificate and synthetic data.
 issuer=await listen((req,res)=>{
  const u=new URL(req.url,issuer);
  if(u.pathname!=='/oidc/logout'||u.searchParams.get('post_logout_redirect_uri')!==site+'/'){res.writeHead(400).end();return}
  providerCalls++;providerReferrer=req.headers.referer;
  res.writeHead(303,{location:site+'/','referrer-policy':'no-referrer'}).end();
 });
 site=await listen(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   if(req.method==='POST')postOrigin=req.headers.origin;
   const request=new Request(new URL(req.url,site),{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})});
   const result=await worker.fetch(request,{DB,APP_MODE:'member',APP_ORIGIN:site,MEMBER_ISSUER:issuer+'/',MEMBER_CLIENT_ID:'synthetic',MEMBER_CLIENT_SECRET:'synthetic',PUBLIC_SITE_ORIGIN:'https://public.example.invalid',MEMBER_WORKSPACE_ENABLED:workspace,BILLING_MODE:'disabled'});
   const headers=Object.fromEntries(result.headers);delete headers['set-cookie'];
   const cookies=result.headers.getSetCookie();if(cookies.length)headers['set-cookie']=cookies;
   res.writeHead(result.status,headers).end(Buffer.from(await result.arrayBuffer()));
  }catch{res.writeHead(500).end()}
 });
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({ignoreHTTPSErrors:true});
 const page=await context.newPage();
 page.setDefaultTimeout(15000);
 for(const mode of ['false','true']){
  workspace=mode;createSession();
  await context.addCookies([{name:'__Host-rr-member',value:token,url:site+'/',secure:true,httpOnly:true,sameSite:'Lax'}]);
  await page.goto(site+'/');
  if(mode==='true'){
   assert.equal(await page.locator('nav[aria-label="Member navigation"] [aria-current="page"]').innerText(),'Dashboard');
   for(const width of [1440,1024,740,390,320]){
    await page.setViewportSize({width,height:850});
    for(const [path,label] of [['/account','Dashboard'],['/account/library','Research library'],['/account/bookmarks','Bookmarks'],['/account/collections','Collections'],['/account/profile','Profile'],['/account/membership','Membership']]){
     const response=await page.goto(site+path);
     assert.equal(response.status(),200);
     assert.match(response.headers()['cache-control'],/no-store/);
     if(['Dashboard','Research library','Bookmarks','Collections'].includes(label)){
      assert.equal(await page.locator('nav[aria-label="Member navigation"] [aria-current="page"]').innerText(),label);
     }else{
      await page.getByLabel('Account menu').click();
      assert.equal(await page.locator('.account-popover [aria-current="page"]').innerText(),label==='Profile'?'My profile':'Membership & billing');
      await page.getByLabel('Account menu').click();
     }
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Horizontal overflow at '+width+' '+path);
    }
   }
   await page.setViewportSize({width:1280,height:850});
   await page.goto(site+'/account/collections');
   await page.getByText('New collection',{exact:true}).click();
   await page.getByLabel('Collection name').fill('Browser collection');
   await page.getByRole('button',{name:'Create collection'}).click();
   await page.getByRole('link',{name:/Browser collection/}).click();
   await page.getByRole('heading',{name:'Browser collection',exact:true}).waitFor();
   await page.locator('.delete-settings > summary').click();
   await page.getByLabel('Confirm deletion of this collection').check();
   await page.getByRole('button',{name:'Delete collection',exact:true}).click();
   await page.getByRole('heading',{name:'Collections',exact:true}).waitFor();
   await page.goto(site+'/account');
   await page.getByLabel('Account menu').click();
   await page.getByRole('link',{name:'My profile',exact:true}).click();
   await page.getByLabel('Display name').fill('Browser fixture');
   await page.getByLabel('Organisation / institution').fill('Browser chambers');
   await page.getByLabel('City',{exact:true}).fill('Patna');
   await page.getByRole('button',{name:'Save profile'}).click();
   await page.waitForLoadState();
   assert.equal(postOrigin,site);
   assert.equal(sql.prepare("SELECT display_name FROM member_profiles WHERE id='m'").get().display_name,'Browser fixture');
   assert.equal(sql.prepare("SELECT organisation FROM member_profiles WHERE id='m'").get().organisation,'Browser chambers');
   await page.getByLabel('Arbitration & ADR',{exact:true}).check();
   await page.getByRole('button',{name:'Save research interests'}).click();
   await page.getByRole('status').filter({hasText:'Research interests saved.'}).waitFor();
   assert.equal(sql.prepare("SELECT research_interests_json FROM member_profiles WHERE id='m'").get().research_interests_json,'["arbitration"]');
   await page.goto(site+'/account');
  }
  if(mode==='true'){
   await page.goto(site+'/account/library');
   await page.getByLabel('Account menu').click();
  }
  const before=providerCalls;
  await Promise.all([page.waitForResponse(r=>r.url().startsWith(issuer+'/oidc/logout')&&r.status()===303),page.getByRole('button',{name:'Sign out'}).click()]);
  await page.getByRole('heading',{name:'Member account',exact:true}).waitFor();
  assert.equal(postOrigin,site);
  assert.equal(providerCalls,before+1);
  assert.equal(providerReferrer,undefined);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM member_sessions').get().n,0);
  assert.equal((await context.request.get(site+'/api/session')).status(),401);
 }
 // Direct presentation/form test with a synthetic server-loaded owner on a separate loopback origin.
 // This is not a test of Cloudflare Access itself; authentication is exercised in the Worker tests.
 const owner={id:'browser-owner',kind:'staff',role:'owner',status:'active'};
 sql.prepare("INSERT INTO staff_accounts(id,issuer,subject,role,status,created_at) VALUES (?,?,?,'owner','active',?)").run(owner.id,'synthetic','browser-owner',now);
 const mediaObjects=new Map(),mediaBucket={async list(){return {objects:[...mediaObjects].map(([key,b])=>({key,size:b.length})),truncated:false}},async put(key,bytes){mediaObjects.set(key,new Uint8Array(bytes));return {key}},async get(key){const bytes=mediaObjects.get(key);return bytes?{size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}:null}};
 let studio;
 studio=await listen(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const request=new Request(new URL(req.url,studio),{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})});
   const result=await editorialRoute(request,DB,owner,now,mediaBucket);
   res.writeHead(result.status,Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
  }catch{res.writeHead(500).end()}
 });
 await page.setViewportSize({width:1440,height:850});
 await page.goto(studio+'/studio');
 const navigationMenu=page.getByRole('navigation',{name:'Studio navigation'});
 await navigationMenu.getByRole('link',{name:'Media library',exact:true}).click();
 await page.getByRole('heading',{name:'Media library',exact:true,level:1}).waitFor();
 assert.equal(await page.locator('.media-storage').count(),0);
 await page.getByRole('link',{name:'Storage & Usage',exact:true}).click();
 await page.getByRole('heading',{name:'Storage and cost protection'}).waitFor();
 assert.match(await page.locator('.media-storage').innerText(),/Account-wide storage monitoring not configured/);
 await page.goto(studio+'/studio/media');
 const addMedia=page.getByRole('button',{name:'+ Add Media',exact:true});
 assert.equal(await page.getByRole('dialog',{name:'Add Media'}).count(),0);
 await addMedia.click();
 await page.getByRole('dialog',{name:'Add Media'}).waitFor();
 await page.getByRole('dialog',{name:'Add Media'}).getByRole('button',{name:'Close',exact:true}).click();
 assert.equal(await page.getByRole('dialog',{name:'Add Media'}).count(),0);
 assert.equal(await addMedia.evaluate(el=>document.activeElement===el),true);
 await addMedia.click();
 await page.getByRole('dialog',{name:'Add Media'}).waitFor();
 await page.getByLabel('Choose image',{exact:true}).setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW4sAAAAASUVORK5CYII=','base64')});
 await page.getByLabel('Image title',{exact:true}).fill('Synthetic image');
 await page.getByLabel('Image description (alt text)',{exact:true}).fill('Synthetic test pixel');
 await page.getByLabel('Image source / credit',{exact:true}).fill('Test author');
 await page.getByLabel('Permission to use',{exact:true}).fill('Synthetic own work');
 await page.getByRole('checkbox',{name:/I confirm the image may be stored/}).check();
 const uploadDialog=page.getByRole('dialog',{name:'Add Media'});
 assert.equal(await uploadDialog.locator('form label:has(input[required]) .required-mark').count(),6);
 assert.equal(await uploadDialog.locator('label:has(input[name="caption"]) .required-mark').count(),0);
 await page.getByRole('button',{name:'Upload image',exact:true}).click();
 await uploadDialog.getByText('Image uploaded successfully. Open the Media Library to view it.',{exact:true}).waitFor();
 assert.equal(await uploadDialog.getByRole('button',{name:'Uploaded',exact:true}).isDisabled(),true);
 await uploadDialog.getByRole('link',{name:'Check Media Library',exact:true}).click();
 await page.getByText('Image uploaded to the private library.',{exact:true}).waitFor();
 const preview=page.getByRole('img',{name:'Synthetic test pixel'});
 await preview.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>document.querySelector('.media-card img')?.naturalWidth===1);
 assert.equal(await preview.count(),1);
 assert.equal(await page.locator('.media-storage').count(),0);
 assert.equal(await page.locator('[data-media-status="approved"] .media-card').count(),1);
 assert.equal(await page.locator('[data-media-status="pending"] .media-card').count(),0);
 assert.equal(await page.locator('.media-card').innerText(),'');
 const ratio=await page.locator('.media-card img').evaluate(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height,nw:el.naturalWidth,nh:el.naturalHeight}));
 assert.ok(Math.abs(ratio.w/ratio.h-ratio.nw/ratio.nh)<0.02,'Gallery preserves native aspect ratio');
 await page.getByRole('link',{name:'Open Synthetic image',exact:true}).click();
 await page.getByRole('dialog',{name:'Attachment details'}).waitFor();
 assert.equal(await page.getByRole('dialog').getByLabel('Image title',{exact:true}).inputValue(),'Synthetic image');
 await page.getByRole('dialog').getByRole('link',{name:'Close',exact:true}).click();
 await page.waitForURL(studio+'/studio/media');
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Media page horizontal overflow at '+width)}
 await page.setViewportSize({width:1440,height:850});
 await page.goto(studio+'/studio');
 await navigationMenu.locator('summary[aria-label="Accounts"]').click();
 await navigationMenu.getByRole('link',{name:'My account',exact:true}).click();
 await page.getByRole('heading',{name:'My staff account'}).waitFor();
 await page.getByRole('heading',{name:'Account information'}).waitFor();
 const roleDisclosure=page.locator('details.account-disclosure').filter({has:page.locator('summary',{hasText:'Role and permissions'})});
 const technicalDisclosure=page.locator('details.account-disclosure').filter({has:page.locator('summary',{hasText:'Technical account details'})});
 assert.equal(await roleDisclosure.evaluate(el=>el.open),false);
 assert.equal(await technicalDisclosure.evaluate(el=>el.open),false);
 await roleDisclosure.locator('summary').click();
 assert.equal(await roleDisclosure.evaluate(el=>el.open),true);
 await technicalDisclosure.locator('summary').click();
 assert.equal(await technicalDisclosure.evaluate(el=>el.open),true);
 await page.getByLabel('Full name',{exact:true}).fill('Browser test owner');
 await page.getByLabel('Designation (optional)',{exact:true}).fill('Editor-in-Chief');
 await page.getByLabel('Professional biography (optional)',{exact:true}).fill('Legal research and editorial oversight.');
 await page.getByRole('button',{name:'Save profile',exact:true}).click();
 await page.getByRole('status').filter({hasText:'Profile saved.'}).waitFor();
 assert.equal(await page.getByLabel('Full name',{exact:true}).inputValue(),'Browser test owner');
 await navigationMenu.getByRole('link',{name:'Staff accounts',exact:true}).click();
 await page.getByRole('heading',{name:'Staff accounts',exact:true}).waitFor();
 assert.equal(await page.getByRole('cell').filter({hasText:'Editor-in-Chief'}).count(),1);
 await navigationMenu.locator('summary[aria-label="Publications"]').click();
 await navigationMenu.getByRole('link',{name:'New publication'}).click();
 await page.locator('[data-settings-heading]').waitFor({state:'visible'});
 await page.evaluate(()=>window.scrollTo(0,0));
 const headerAlignment=await page.evaluate(()=>{const a=document.querySelector('.topbar').getBoundingClientRect(),b=document.querySelector('.settings-heading').getBoundingClientRect(),l=document.querySelector('.sidebar-heading').getBoundingClientRect();return {workspace:a.bottom,settings:b.bottom,navigation:l.bottom,scroll:window.scrollY}});
 assert.ok(Math.abs(headerAlignment.workspace-headerAlignment.settings)<=2&&Math.abs(headerAlignment.workspace-headerAlignment.navigation)<=2,'Workspace and sidebar header baselines align: '+JSON.stringify(headerAlignment));
 await page.getByLabel('Publication title').fill('Browser editorial note');
 assert.equal(await page.getByLabel('URL slug').inputValue(),'browser-editorial-note');
 // Both sidebars collapse independently; hidden fields still participate in form validation.
 const writingWidth=()=>page.locator('.writing-column').evaluate(el=>el.getBoundingClientRect().width);
 const initialWidth=await writingWidth();
 await page.getByRole('button',{name:'Hide navigation',exact:true}).click();
 assert.equal(await page.locator('#studio-sidebar').isVisible(),true,'Collapsed rail remains navigable');
 assert.equal(await page.locator('.shell').evaluate(el=>el.classList.contains('navigation-collapsed')),true);
 assert.equal(await page.getByRole('navigation',{name:'Studio navigation'}).getByRole('link',{name:'Dashboard'}).isVisible(),true);
 assert.equal(await page.locator('#studio-sidebar .sidebar-link-label').first().isVisible(),false);
 assert.equal(await navigationMenu.locator('summary[aria-label="Accounts"]').isVisible(),true);
 await navigationMenu.locator('summary[aria-label="Accounts"]').click();
 assert.equal(await navigationMenu.getByRole('link',{name:'My account',exact:true}).isVisible(),true);
 await navigationMenu.locator('summary[aria-label="Accounts"]').click();
 assert.equal(await page.locator('[data-toggle-navigation] svg').count(),1);
 assert.equal(await page.locator('#studio-sidebar [data-toggle-navigation]').count(),1);
 assert.equal(await page.locator('[data-settings-dock] [data-toggle-settings]').count(),1);
 assert.equal(await page.locator('.topbar .sidebar-toggle').count(),0);
 assert.ok(await writingWidth()>initialWidth);
 const navHiddenWidth=await writingWidth();
 await page.getByRole('button',{name:'Hide settings',exact:true}).click();
 assert.equal(await page.locator('#publication-settings').isVisible(),false);
 assert.ok(await writingWidth()>navHiddenWidth);
 await page.getByRole('button',{name:'Show navigation',exact:true}).click();
 assert.equal(await page.locator('#publication-settings').isVisible(),false);
 await page.getByRole('button',{name:'Create draft'}).click();
 assert.equal(await page.locator('#publication-settings').isVisible(),true,'Required metadata must reopen the settings panel');
 assert.equal(await page.getByLabel('Publication title').inputValue(),'Browser editorial note');
 await page.getByRole('tab',{name:'SEO',exact:true}).click();
 await page.getByLabel('Description',{exact:true}).fill('Synthetic browser test');
 assert.equal(await page.locator('.writing-column .references-panel').count(),1);
 assert.equal(await page.locator('.writing-column .seo-panel').count(),1);
 assert.equal(await page.locator('#publication-settings .featured-image-panel').count(),1);
 assert.equal(await page.locator('#publication-settings .references-panel').count(),0);
 assert.equal(await page.locator('[data-seo-preview-title]').innerText(),'Browser editorial note | Rule & Ratio');
 assert.equal(await page.locator('[data-seo-preview-description]').innerText(),'Synthetic browser test');
 await page.getByLabel('SEO title (optional)',{exact:true}).fill('Search optimized headline');
 await page.getByLabel('Meta description (optional)',{exact:true}).fill('Search metadata summary');
 await page.getByLabel('Focus keyword (optional)',{exact:true}).fill('headline');
 await page.getByLabel('Social title (optional)',{exact:true}).fill('Social headline');
 await page.getByLabel('Exclude from search engine indexing',{exact:true}).check();
 assert.equal(await page.locator('[data-seo-preview-title]').innerText(),'Search optimized headline | Rule & Ratio');
 assert.equal(await page.locator('[data-seo-preview-description]').innerText(),'Search metadata summary');
 assert.equal(await page.locator('[data-social-title]').innerText(),'Social headline');
 assert.match(await page.locator('[data-seo-analysis]').innerText(),/exclusion requested/);
 assert.match(await page.locator('[data-seo-analysis]').innerText(),/Pre-publication SEO checklist/);
 assert.match(await page.locator('[data-seo-analysis]').innerText(),/applicable editorial checks passed/);
 assert.match(await page.locator('[data-seo-title-count]').innerText(),/65 suggested/);
 const catalogueUrl='https://ruleandratio.in/rr-seo-catalogue.json';
 await page.route(catalogueUrl,async route=>{
  assert.equal(route.request().method(),'GET');assert.equal(route.request().url(),catalogueUrl);assert.equal(route.request().postData(),null);
  await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({schema:'rr.seo-catalogue.v1',articles:[{path:'/research/related-headline/',title:'Related headline',areas:['constitutional-law']},{path:'//evil.invalid/research/a/',title:'Unsafe headline',areas:['constitutional-law']}]})});
 });
 await page.getByRole('button',{name:'Find related publications'}).click();
 await page.locator('[data-seo-link-results]').getByRole('link',{name:'Related headline'}).waitFor();
 assert.equal(await page.locator('[data-seo-link-results] a').count(),1);
 assert.equal(await page.locator('[data-seo-link-results] a').getAttribute('href'),'https://ruleandratio.in/research/related-headline/');
 await page.unroute(catalogueUrl);
 await page.route(catalogueUrl,route=>route.fulfill({status:503,contentType:'text/plain',headers:{'access-control-allow-origin':'*'},body:'Unavailable'}));
 await page.getByRole('button',{name:'Find related publications'}).click();
 await page.waitForFunction(()=>document.querySelector('[data-seo-link-status]')?.textContent.includes('Public catalogue unavailable'));
 assert.equal(await page.locator('[data-seo-link-results] a').count(),0);
 await page.unroute(catalogueUrl);
 await page.getByRole('button',{name:'Hide settings',exact:true}).click();
 assert.equal(await page.locator('.seo-panel').isVisible(),true);
 assert.equal(await page.locator('.references-panel').isVisible(),false);
 await page.getByRole('tab',{name:'SEO',exact:true}).press('ArrowLeft');
 assert.equal(await page.locator('.references-panel').isVisible(),true);
 assert.equal(await page.locator('.seo-panel').isVisible(),false);
 await page.getByRole('button',{name:'Show settings',exact:true}).click();
 await page.getByLabel('Author',{exact:true}).fill('Test author');
 await page.getByRole('searchbox',{name:'Find areas of law'}).fill('constitutional');
 assert.equal(await page.getByLabel('Criminal law',{exact:true}).isVisible(),false);
 await page.getByLabel('Constitutional law',{exact:true}).check();
 await page.getByRole('searchbox',{name:'Find areas of law'}).fill('criminal');
 assert.equal(await page.getByLabel('Constitutional law',{exact:true}).isVisible(),true);
 await page.getByRole('searchbox',{name:'Find areas of law'}).fill('');
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.getByLabel('Article content (Markdown)',{exact:true}).fill('\n## Test\n\nSynthetic body.\n');
 await page.getByLabel('Reference 1 title',{exact:true}).fill('Primary source');
 await page.getByLabel('Reference 1 URL',{exact:true}).fill('https://example.invalid/authority');
 await page.getByLabel('Reference 1 pinpoint',{exact:true}).fill('Section 1');
 const imageId=sql.prepare('SELECT id FROM staff_media_assets').get().id;
 await page.getByRole('button',{name:'Choose image',exact:true}).click();
 const initialPicker=page.getByRole('dialog',{name:'Choose featured image'});
 await initialPicker.getByRole('button',{name:'Select Synthetic image',exact:true}).click();
 await initialPicker.getByRole('button',{name:'Use selected image',exact:true}).click();
 assert.equal(await page.locator('#featured-media').inputValue(),imageId+':1');
 await page.getByText('Unsaved selection — save the article to apply.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Create draft'}).click();
 await page.getByRole('heading',{name:'Browser editorial note',exact:true,level:1}).waitFor();
 await page.locator('.featured-proof img').waitFor();
 await page.waitForFunction(()=>document.querySelector('.featured-proof img')?.naturalWidth===1);
 const docURL=page.url();
 await page.getByRole('navigation',{name:'Publication sections'}).getByRole('link',{name:'Edit content'}).click();
 assert.match(page.url(),/view=edit/);
 assert.equal(await page.locator('.authoring').count(),1);
 assert.equal(await page.getByRole('heading',{name:'Publication details',exact:true}).count(),0,'Structured edit must not duplicate read-only metadata');
 const widths=await page.locator('.authoring').evaluate(el=>({writing:el.querySelector('.writing-column').getBoundingClientRect().width,settings:el.querySelector('.settings-column').getBoundingClientRect().width,writingTop:el.querySelector('.writing-column').getBoundingClientRect().top,settingsTop:el.querySelector('.settings-column').getBoundingClientRect().top}));
 assert.ok(widths.writing>=widths.settings*2,'Desktop writing area should occupy most of the editor');
 assert.ok(widths.settingsTop<widths.writingTop,'Settings start at viewport top');
 const actionOrder=await page.evaluate(()=>({save:document.querySelector('button[form="article-edit-form"]').getBoundingClientRect().top,editor:document.querySelector('.writing-column').getBoundingClientRect().top}));
 assert.ok(actionOrder.save<actionOrder.editor,'Save button should precede the editor');
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const pinned=await page.evaluate(()=>{
  const left=document.querySelector('#studio-sidebar'),dock=document.querySelector('[data-settings-dock]'),settings=document.querySelector('#publication-settings');
  const y=window.scrollY;settings.scrollTop=settings.scrollHeight;
  const last=settings.querySelector('.featured-image-panel').getBoundingClientRect();
  return {y,afterY:window.scrollY,left:Math.abs(left.getBoundingClientRect().top),right:Math.abs(dock.getBoundingClientRect().top),rightBottom:dock.getBoundingClientRect().bottom,viewport:innerHeight,scroll:settings.scrollTop,lastBottom:last.bottom};
 });
 assert.ok(pinned.y>0,'Main article must be scrollable');
 assert.ok(pinned.left<=2&&pinned.right<=2,'Both sidebars remain at viewport top during article scrolling');
 assert.ok(pinned.rightBottom<=pinned.viewport+2&&pinned.lastBottom<=pinned.viewport+2,'Last settings item must be reachable');
 assert.equal(pinned.y,pinned.afterY,'Settings scroll must not move article');
 await page.evaluate(()=>{document.querySelector('#publication-settings').scrollTop=0;window.scrollTo(0,0)});
 const savedTitle=await page.getByLabel('Publication title').inputValue();
 await page.getByRole('button',{name:'Hide settings',exact:true}).click();
 await page.getByRole('button',{name:'Show settings',exact:true}).click();
 assert.equal(await page.getByLabel('Publication title').inputValue(),savedTitle);

 assert.equal(await page.locator('textarea[name="body"]').count(),1,'Expected structured editor after creation; heading: '+await page.locator('h1').innerText());
 const originalRevision=sql.prepare("SELECT current_revision_hash FROM editorial_documents WHERE title='Browser editorial note'").get().current_revision_hash;
 assert.equal(await page.getByLabel('Article content (Markdown)',{exact:true}).inputValue(),'\n## Test\n\nSynthetic body.\n');
 await page.getByRole('button',{name:'Save new revision'}).click();
 await page.getByRole('navigation',{name:'Publication sections'}).getByRole('link',{name:'Edit content'}).click();
 assert.equal(sql.prepare("SELECT current_revision_hash FROM editorial_documents WHERE title='Browser editorial note'").get().current_revision_hash,originalRevision);
 await page.getByRole('tab',{name:'SEO',exact:true}).click();
 assert.equal(await page.getByLabel('SEO title (optional)',{exact:true}).inputValue(),'Search optimized headline');
 assert.equal(await page.getByLabel('Meta description (optional)',{exact:true}).inputValue(),'Search metadata summary');
 assert.equal(await page.getByLabel('Exclude from search engine indexing',{exact:true}).isChecked(),true);
 await page.getByLabel('Description',{exact:true}).fill('Updated description');
 await page.getByRole('tab',{name:'References',exact:true}).click();
 const rich=page.getByRole('textbox',{name:'Visual article content'});
 await rich.fill('Synthetic visual body.');
 const selectVisualText=()=>page.evaluate(()=>{const box=document.querySelector('[data-visual-content]');box.focus();const r=document.createRange();r.selectNodeContents(box);const selection=getSelection();selection.removeAllRanges();selection.addRange(r);document.dispatchEvent(new Event('selectionchange'))});
 await selectVisualText();
 await page.getByRole('button',{name:'Paragraph',exact:true}).click();
 await selectVisualText();
 await page.getByRole('button',{name:'Bold',exact:true}).click();
 assert.match(await rich.innerHTML(),/<(?:b|strong)>|font-weight:\s*(?:bold|700)/i,'Bold toolbar must visibly apply emphasis before saving');
 // Synthetic Word-like clipboard content with an event attribute that must not survive.
 await selectVisualText();
 await rich.evaluate(box=>{
  const data=new DataTransfer();
  data.setData('text/html','<p><b>Synthetic visual body</b></p><p><span style="font-weight:700" onclick="alert(1)">Pasted bold</span> <s>obsolete</s></p><table><thead><tr><th>Provision</th><th>Effect</th></tr></thead><tbody><tr><td>Section 1</td><td>Applies</td></tr></tbody></table>');
  data.setData('text/plain','Synthetic visual body Pasted bold obsolete Provision Effect Section 1 Applies');
  box.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 });
 assert.match(await rich.innerHTML(),/<(?:b|strong)>Pasted bold|font-weight:\s*(?:bold|700)[^>]*>Pasted bold/i);
 assert.equal(await rich.locator('table').count(),1);
 assert.equal(await rich.locator('[onclick]').count(),0);
 for(let i=2;i<=6;i++){
  if(i>2)await page.getByRole('button',{name:'Add reference'}).click();
  await page.getByLabel('Reference '+i+' title',{exact:true}).fill('Additional authority '+i);
  await page.getByLabel('Reference '+i+' URL',{exact:true}).fill('https://example.invalid/authority-'+i);
  await page.getByLabel('Reference '+i+' pinpoint',{exact:true}).fill('Paragraph '+i);
 }
 assert.equal(await page.locator('[data-source-list] [data-source-index]').count(),6);
 await page.getByRole('button',{name:'Add reference'}).click();
 await page.locator('[data-source-index="6"] [data-remove-source]').click();
 assert.equal(await page.locator('[data-source-list] [data-source-index]').count(),6);
 const visualMarkup=await rich.innerHTML();
 await page.getByRole('button',{name:'Save new revision'}).click();
 await page.waitForLoadState();
 assert.equal(page.url(),docURL,'Save did not return to overview. Editor markup: '+visualMarkup+'; current page: '+(await page.locator('main').innerText()).slice(0,1800));
 await page.getByRole('navigation',{name:'Publication sections'}).getByRole('link',{name:'Edit content'}).click();
 assert.notEqual(sql.prepare("SELECT current_revision_hash FROM editorial_documents WHERE title='Browser editorial note'").get().current_revision_hash,originalRevision);
 await page.getByRole('link',{name:'Advanced source editor',exact:true}).click();
 const source=await page.getByLabel('Draft source',{exact:true}).inputValue();
 assert.match(source,/Updated description/);
 assert.match(source,/Additional authority 6/);
 assert.match(source,/\*\*Synthetic visual body/);
 assert.match(source,/\*\*Pasted bold\*\*/);
 assert.match(source,/~~obsolete~~/);
 assert.match(source,/\| Provision \| Effect \|/);
 assert.doesNotMatch(source,/authority-7/);
 await page.getByRole('link',{name:'Structured article editor',exact:true}).click();
 assert.equal(await page.locator('#featured-media').inputValue(),imageId+':1');
 await page.getByRole('button',{name:'Remove image',exact:true}).click();
 await page.getByRole('button',{name:'Save new revision'}).click();
 await page.getByRole('navigation',{name:'Publication sections'}).getByRole('link',{name:'Edit content'}).click();
 await page.getByRole('button',{name:'Choose image',exact:true}).click();
 const picker=page.getByRole('dialog',{name:'Choose featured image'});
 await picker.waitFor();
 await picker.getByRole('searchbox',{name:'Search images'}).fill('missing title');
 await picker.getByText('No matching images.',{exact:true}).waitFor();
 await picker.getByRole('searchbox',{name:'Search images'}).fill('Synthetic image');
 await picker.getByRole('button',{name:'Select Synthetic image',exact:true}).click();
 await picker.getByRole('button',{name:'Close',exact:true}).click();
 assert.equal(await page.locator('#featured-media').inputValue(),'');
 await page.getByRole('button',{name:'Choose image',exact:true}).click();
 await picker.getByRole('button',{name:'Select Synthetic image',exact:true}).click();
 await picker.getByRole('button',{name:'Use selected image',exact:true}).click();
 assert.equal(await page.locator('#featured-media').inputValue(),imageId+':1');
 await page.getByText('Unsaved selection — save the article to apply.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Submit for legal review'}).click();
 await page.getByText('Save your changes before submitting the saved revision for legal review.',{exact:true}).waitFor();
 assert.match(page.url(),/view=edit/);
 await page.getByRole('button',{name:'Save new revision'}).click();
 await page.locator('.featured-proof img').waitFor();
 await page.waitForFunction(()=>document.querySelector('.featured-proof img')?.naturalWidth===1);
 assert.match(await page.locator('.featured-proof').innerText(),/Synthetic own work/);
 await page.getByRole('navigation',{name:'Publication sections'}).getByRole('link',{name:'Edit content'}).click();
 assert.equal(await page.locator('#featured-media').inputValue(),imageId+':1');
 await page.getByRole('button',{name:'Submit for legal review'}).click();
 await page.getByRole('navigation',{name:'Publication sections'}).getByRole('link',{name:'Legal review'}).click();
 await page.getByLabel('Actual reviewer name').fill('Synthetic reviewer');
 assert.equal(await page.getByRole('heading',{name:'Featured image verification'}).count(),1);
 assert.equal(await page.locator('.featured-proof img').count(),1);
 assert.equal(await page.getByRole('button',{name:'Record review'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Prepare public candidate'}).count(),0);
 for(const width of [1440,1024,740,390,320]){
  await page.setViewportSize({width,height:850});
  for(const url of [studio+'/studio',studio+'/studio/documents',studio+'/studio/accounts',studio+'/studio/accounts?view=staff',studio+'/studio/create',studio+'/studio/create?mode=source',docURL,docURL+'?view=edit',docURL+'?view=review',docURL+'?view=release',docURL+'?view=history',docURL+'?view=settings']){
   const response=await page.goto(url);
   assert.equal(response.status(),200,url);
   assert.match(response.headers()['cache-control'],/no-store/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Studio horizontal overflow at '+width+' '+url);
  }
 }
 await page.goto(studio+'/studio/documents');
 await page.getByLabel('Search titles').fill('Browser editorial');
 await page.getByLabel('Editorial status').selectOption('in-review');
 await page.getByRole('button',{name:'Filter',exact:true}).click();
 await page.getByText('1 matching publication · Page 1',{exact:true}).waitFor();
 await context.close();
 console.log('Studio Chromium tests passed: native same-origin profile/logout POST, OIDC redirect, referrer suppression and session revocation.');
}finally{
 if(browser)await browser.close();
 for(const server of servers)await new Promise(resolve=>server.close(resolve));
 sql.close();rmSync(tmp,{recursive:true,force:true});
}
