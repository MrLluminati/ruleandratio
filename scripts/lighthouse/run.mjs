// RR-LH-001: guarded baseline collector. No deployment or publishing authority.
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {spawn, execFileSync} from 'node:child_process';
import {readFile, writeFile, readdir, mkdir, mkdtemp, rm, realpath, lstat} from 'node:fs/promises';
import {createReadStream, readFileSync} from 'node:fs';
import {tmpdir, platform, arch, release, cpus} from 'node:os';
import {join, resolve, relative, isAbsolute, sep, dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {POLICY, SHA1, SHA256} from './config.mjs';
import {evaluateGroup} from './assert.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const ORIGIN = 'http://127.0.0.1:4173';
const FIXTURE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Synthetic Lighthouse validation fixture"><meta name="robots" content="noindex,follow"><title>RR synthetic fixture</title></head><body><main><h1>RR synthetic fixture</h1><p>No publication material.</p><a href="/">Fixture home</a></main></body></html>';
const ROUTES = Object.freeze({synthetic:['/'], 'public-preview':['/','/education/msmed-act-section-16/']});
const NOINDEX = 'Intentional isolated non-indexing preview; not production SEO clearance.';
const PINS = Object.freeze({'package.json':'2cc6940dd8624456842c987f72f39de30a6ab2703fc5810699d3a9d11b6727b6','package-lock.json':'a23e96cf7f24f2c9df59f7ec52e87d4d37ce9f976f982451efb3c670c17e10dd','config.mjs':'8720d7b51739927d6567294908fe6b933bb6cea43b1062b93ca11f79b6f99a14','assert.mjs':'93ba547f9d5d334cc1647ee56aeeebf99eb54e647103fe416bed3e699c195556','assert.test.mjs':'88caaead2507d2498540b75d4463dcb32cf352a2f227ba158311d4e12741d428'});
const sha = b=>createHash('sha256').update(b).digest('hex');
async function fileHash(p){const h=createHash('sha256');for await(const b of createReadStream(p))h.update(b);return h.digest('hex');}
const requireCondition=(v,m)=>{if(!v)throw Error(m);};
const safePath=(base,p)=>{const r=relative(base,p);return r!==''&&!r.startsWith('..'+sep)&&r!=='..'&&!isAbsolute(r);};
const bound=async(p,ms,label)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timeout')),ms);})]);}finally{clearTimeout(timer);}};
const json=(p,v)=>writeFile(p,JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const distinct=xs=>[...new Set(xs)].sort();
const isDisabledFlag=s=>/^--(?:no-sandbox|disable-(?:setuid-sandbox|namespace-sandbox|seccomp-filter-sandbox|gpu-sandbox|sandbox|web-security|site-isolation-trials)|single-process|no-zygote|ignore-certificate-errors|allow-insecure-localhost)(?:=|$)/i.test(s);
export function validateOptions(e){
 const scope=e.RR_LH_SCOPE, commit=e.RR_LH_COMMIT, chrome=e.RR_LH_CHROME, browserVersion=e.RR_LH_CHROME_VERSION, browserHash=e.RR_LH_CHROME_SHA256;
 requireCondition(Object.hasOwn(ROUTES,scope),'Unapproved scope');
 requireCondition(e.RR_LH_PUBLIC_ONLY==='yes','Explicit synthetic/public-only confirmation required');
 requireCondition(SHA1.test(commit||''),'Exact reviewed commit required');
 requireCondition(isAbsolute(chrome||'')&&SHA256.test(browserHash||'')&&/^\d+\.\d+\.\d+\.\d+$/.test(browserVersion||''),'Exact reviewed browser path/version/hash required');
 requireCondition(e.RR_LH_SECURITY_CLEARANCE==='yes','Fresh security and cost review required');
 // Disposable proof only. Never merge this adaptation into the accepted candidate.
 if(e.GITHUB_ACTIONS==='true'){
  requireCondition(scope==='synthetic'&&e.RR_LH_STAGE==='synthetic'&&e.GITHUB_REPOSITORY==='MrLluminati/ruleandratio'&&e.GITHUB_EVENT_NAME==='pull_request'&&e.GITHUB_RUN_ATTEMPT==='1'&&e.GITHUB_BASE_REF==='rr-lh-001-i06'&&e.GITHUB_HEAD_REF==='rr-lh-001-proof-disposable','Disposable CI identity mismatch');
  const event=JSON.parse(readFileSync(e.GITHUB_EVENT_PATH,'utf8')), pr=event.pull_request;
  requireCondition(event.action==='opened'&&Number.isSafeInteger(event.number)&&event.number>0&&e.GITHUB_REF===`refs/pull/${event.number}/merge`&&pr?.draft===true&&pr.base?.repo?.full_name==='MrLluminati/ruleandratio'&&pr.head?.repo?.full_name==='MrLluminati/ruleandratio'&&pr.base.ref==='rr-lh-001-i06'&&pr.base.sha==='e44b66274f17eebfc02cd0c48cb7e567e211492e'&&pr.head.ref==='rr-lh-001-proof-disposable'&&pr.head.sha===commit,'Disposable PR identity mismatch');
 }
 return {scope,commit,chrome,browserVersion,browserHash:browserHash.toLowerCase()};
}
export function checkSandbox(rows,text,os){
 if(os==='win32'){
  const renderers=rows.filter(r=>r[1]==='Renderer');
  return renderers.length>0&&renderers.every(r=>r[3]==='Renderer'&&r[4]==='Lockdown'&&/\bUntrusted\b/.test(r[5]||''));
 }
 if(os==='linux')return /\bYou are adequately sandboxed\b/i.test(text)&&!/(?:not|inadequately) sandboxed/i.test(text)&&/(?:Namespace Sandbox|SUID Sandbox)\s+Yes/i.test(text)&&/Seccomp-BPF sandbox\s+Yes/i.test(text);
 return false;
}
export function toRun(lhr,identity,proof){
 requireCondition(lhr&&lhr.lighthouseVersion===POLICY.lighthouseVersion&&!lhr.runtimeError,'Invalid Lighthouse result');
 const expected=new URL(identity.route,identity.origin).href;
 requireCondition(lhr.requestedUrl===expected&&lhr.finalDisplayedUrl===expected&&lhr.mainDocumentUrl===expected,'Lighthouse URL mismatch');
 const audits=lhr.audits||{}, categories=lhr.categories||{};
 const scores=Object.fromEntries(Object.entries({performance:'performance',accessibility:'accessibility',bestPractices:'best-practices',seo:'seo'}).map(([k,v])=>[k,categories[v]?.score]));
 const metrics=Object.fromEntries(Object.entries({lcp:'largest-contentful-paint',cls:'cumulative-layout-shift',tbt:'total-blocking-time',fcp:'first-contentful-paint',speedIndex:'speed-index'}).map(([k,v])=>[k,audits[v]?.numericValue]));
 requireCondition(['performance','accessibility','best-practices','seo'].every(k=>Array.isArray(categories[k]?.auditRefs)),'Missing audit references');
 const refs=Object.values(categories).flatMap(c=>c.auditRefs||[]);
 const bad=id=>{const a=audits[id];return !a||a.scoreDisplayMode==='error'||(typeof a.score==='number'&&a.score<1);};
 const failedAudits=distinct(refs.map(r=>r.id).filter(bad));
 const seoFailedAudits=distinct((categories.seo?.auditRefs||[]).map(r=>r.id).filter(bad));
 requireCondition(Object.values(scores).every(x=>finite(x)&&x<=1)&&Object.values(metrics).every(finite),'Missing numeric results');
 const network=audits['network-requests']?.details?.items, resources=audits['resource-summary']?.details?.items;
 requireCondition(Array.isArray(network)&&Array.isArray(resources),'Missing network/resource evidence');
 const main=network.find(r=>r.url===expected&&r.resourceType==='Document');
 requireCondition(main&&main.statusCode===200,'Main document status not verified');
 const thirdPartyOrigins=distinct(network.flatMap(r=>{try{const u=new URL(r.url);return /^https?:$/.test(u.protocol)&&u.origin!==identity.origin?[u.origin]:[];}catch{return [];}}));
 const bytes=t=>{const item=resources.find(r=>r.resourceType===t);if(!item){requireCondition(!network.some(r=>String(r.resourceType).toLowerCase()===t),'Resource summary missing');return 0;}requireCondition(finite(item.transferSize),'Invalid transfer bytes');return item.transferSize;};
 return {...proof,identity,status:'valid',requestedUrl:expected,finalUrl:lhr.finalDisplayedUrl,httpStatus:main.statusCode,scores,metrics,failedAudits,seoFailedAudits,thirdPartyOrigins,jsBytes:bytes('script'),imageBytes:bytes('image')};
}
async function inventory(base){const files=[];async function walk(p){for(const ent of (await readdir(p,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))){const f=join(p,ent.name);requireCondition(!ent.isSymbolicLink(),'Symlink in build');if(ent.isDirectory())await walk(f);else{requireCondition(ent.isFile(),'Non-regular build file');files.push({path:relative(base,f).split(sep).join('/'),sha256:await fileHash(f)});}}}await walk(base);return files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.xml':'application/xml','.txt':'text/plain','.wasm':'application/wasm','.pdf':'application/pdf'};
async function startServer(base){const root=await realpath(base);const server=createServer(async(req,res)=>{try{if(!['GET','HEAD'].includes(req.method)||req.headers.host!=='127.0.0.1:4173')return res.writeHead(403).end();const u=new URL(req.url,ORIGIN);if(u.origin!==ORIGIN||/%(?:2f|5c|2e|00)/i.test(u.pathname))return res.writeHead(400).end();const name=decodeURIComponent(u.pathname).replace(/^\//,'')+(u.pathname.endsWith('/')?'index.html':'');const f=resolve(root,name);if(!safePath(root,f))return res.writeHead(403).end();const real=await realpath(f);if(!safePath(root,real)||!(await lstat(real)).isFile())return res.writeHead(404).end();const ext=real.match(/\.[^.]+$/)?.[0];res.writeHead(200,{'Content-Type':mime[ext]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});if(req.method==='HEAD')return res.end();createReadStream(real).on('error',()=>res.destroy()).pipe(res);}catch{res.writeHead(404).end();}});await new Promise((ok,bad)=>{server.once('error',bad);server.listen(4173,'127.0.0.1',ok);});return server;}
function endpointBinding(port){
 const cmd=process.platform==='linux'?['ss',['-H','-ltn']]:['netstat.exe',['-ano','-p','tcp']];
 const out=execFileSync(cmd[0],cmd[1],{encoding:'utf8',timeout:5000,windowsHide:true});
 const rows=out.split(/\r?\n/).map(x=>x.trim().split(/\s+/)).filter(r=>process.platform==='linux'?r[0]==='LISTEN':r[0]==='TCP'&&r[3]==='LISTENING');
 const addresses=rows.map(r=>process.platform==='linux'?r[3]:r[1]).filter(x=>x?.endsWith(':'+port));
 requireCondition(addresses.length>0&&addresses.every(x=>x===`127.0.0.1:${port}`||x===`[::1]:${port}`),'Debug endpoint is not proven loopback-only');return addresses;
}
async function sandboxProof(browser,dir,label){const page=await browser.newPage();try{const cdp=await page.createCDPSession();const {arguments:args}=await cdp.send('Browser.getBrowserCommandLine');await cdp.detach();requireCondition(Array.isArray(args)&&!args.some(isDisabledFlag)&&args.includes('--remote-debugging-address=127.0.0.1')&&args.includes('--remote-debugging-port=0')&&args.includes('--enable-automation')&&args.some(a=>a.startsWith('--user-data-dir=')),'Unsafe actual browser command line');await page.goto('chrome://sandbox',{waitUntil:'domcontentloaded',timeout:15000});await page.waitForFunction(()=>document.body.innerText.length>100,{timeout:10000});const proof=await page.evaluate(()=>({rows:[...document.querySelectorAll('tr')].map(r=>[...r.cells].map(c=>c.innerText.trim())),text:document.body.innerText}));await json(join(dir,`sandbox-${label}.json`),{...proof,args});requireCondition(checkSandbox(proof.rows,proof.text,process.platform),'Sandbox diagnostics not sufficient');return true;}finally{await page.close();}}
async function runAttempt({opts,identity,dir,base,lighthouse,desktopConfig,puppeteer}){
 const profile=await mkdtemp(join(dir,'chrome-profile-'));let child,browser,page;let childExited=false;let browserErr='';let securityFailure=false;
 try{
  const args=['--headless=new',`--user-data-dir=${profile}`,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--enable-automation','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1','about:blank'];
  child=spawn(opts.chrome,args,{stdio:['ignore','ignore','pipe'],windowsHide:true,shell:false});child.on('exit',()=>childExited=true);child.on('error',e=>{browserErr=String(e.message);childExited=true;});child.stderr.on('data',b=>{if(browserErr.length<20000)browserErr+=String(b).slice(0,20000-browserErr.length);});
  let port;for(let n=0;n<80;n++){if(childExited)throw Error('Chrome failed to start');try{const raw=await readFile(join(profile,'DevToolsActivePort'),'utf8');port=Number(raw.split(/\r?\n/)[0]);if(Number.isInteger(port)&&port>0&&port<65536)break;}catch{}await delay(250);}
  requireCondition(Number.isInteger(port)&&port>0&&port<65536,'No Chrome debugging port');
  securityFailure=true;const bindings=endpointBinding(port);const endpoint=`http://127.0.0.1:${port}`;const v=await (await fetch(endpoint+'/json/version',{redirect:'error',signal:AbortSignal.timeout(5000)})).json();
  requireCondition(v.Browser?.endsWith('/'+opts.browserVersion),'Actual Chrome version differs');const ws=new URL(v.webSocketDebuggerUrl);requireCondition(ws.protocol==='ws:'&&ws.hostname==='127.0.0.1'&&Number(ws.port)===port,'Unsafe debugging websocket');
  browser=await puppeteer.connect({browserWSEndpoint:ws.href,protocolTimeout:20000});await sandboxProof(browser,dir,'before');await json(join(dir,'debug-endpoint.json'),{bindings,browser:v.Browser});securityFailure=false;
  const url=new URL(identity.route,identity.origin).href;const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});const file=join(base,identity.route.slice(1),'index.html');requireCondition(response.status===200&&sha(Buffer.from(await response.arrayBuffer()))===await fileHash(file),'Served page bytes differ');
  page=await browser.newPage(); // target has not been visited in this fresh browser profile.
  const flags={port,hostname:'127.0.0.1',output:['json','html'],onlyCategories:['performance','accessibility','best-practices','seo'],logLevel:'error',disableStorageReset:false};
  const result=await bound(lighthouse(url,flags,identity.profile==='desktop'?desktopConfig:undefined,page),120000,'Lighthouse');
  requireCondition(result&&Array.isArray(result.report)&&result.report.length===2&&result.report.every(x=>typeof x==='string'),'Raw report output missing');
  const [raw,html]=result.report;requireCondition(JSON.parse(raw).lighthouseVersion===POLICY.lighthouseVersion&&html.includes('<html'),'Report format mismatch');await writeFile(join(dir,'report.json'),raw,{flag:'wx'});await writeFile(join(dir,'report.html'),html,{flag:'wx'});
  page=await browser.newPage();const pre=await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});requireCondition(pre?.status()===200&&page.url()===url,'Page verification failed');
  const dom=await page.evaluate(()=>({title:document.title,lang:document.documentElement.lang,main:!!document.querySelector('main'),heading:!!document.querySelector('h1'),description:!!document.querySelector('meta[name="description"]')?.content,robots:[...document.querySelectorAll('meta[name="robots"]')].map(x=>x.content),links:[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href'))}));
  const target=opts.scope==='synthetic'?'/':'/education/msmed-act-section-16/';const pathResponse=await fetch(new URL(target,ORIGIN),{redirect:'error',signal:AbortSignal.timeout(10000)});const keyPathsPassed=!!(dom.title&&dom.lang&&dom.main&&dom.heading&&dom.description&&dom.robots.length===1&&dom.robots[0].toLowerCase().split(/\s*,\s*/).includes('noindex')&&pathResponse.status===200&&(identity.route!=='/'||dom.links.includes(target)));await pathResponse.arrayBuffer();await json(join(dir,'page-proof.json'),{dom,keyPathsPassed,servedSha256:await fileHash(file)});
  securityFailure=true;await sandboxProof(browser,dir,'after');endpointBinding(port);securityFailure=false;
  const run=toRun(result.lhr,identity,{id:dir.split(sep).at(-1),pageVerified:true,sandboxVerified:true,coldProfile:true,keyPathsPassed,jsonSha256:sha(raw),htmlSha256:sha(html),evidenceRef:relative(dirname(dirname(dir)),dir).split(sep).join('/')});if(run.thirdPartyOrigins.length)run.keyPathsPassed=false;await json(join(dir,'run.json'),run);return run;
 }catch(e){await json(join(dir,'failure.json'),{message:String(e.message),securityFailure,browserErr});if(securityFailure||!browser)throw Error('Browser/security prerequisite failed; stop, no replacement');return {id:dir.split(sep).at(-1),status:'invalid',reason:String(e.message),evidenceRef:relative(dirname(dirname(dir)),join(dir,'failure.json')).split(sep).join('/')};}
 finally{if(browser){try{await bound(browser.close(),8000,'Browser close');}catch{browser.disconnect();}}if(child&&!childExited){child.kill();for(let i=0;i<20&&!childExited;i++)await delay(100);}if(child&&!childExited)throw Error('Browser cleanup failed; stop');await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:300});}
}
async function main(){
 const opts=validateOptions(process.env);requireCondition(['win32','linux'].includes(process.platform)&&(!process.getuid||process.getuid()!==0),'Unsupported or elevated Linux runtime');if(process.platform==='win32'){const groups=execFileSync(join(process.env.SystemRoot||'C:\\Windows','System32','whoami.exe'),['/groups','/fo','csv','/nh'],{encoding:'utf8',timeout:5000,windowsHide:true});requireCondition(/S-1-16-8192\b/.test(groups)&&!/S-1-16-(?:12288|16384|20480)\b/.test(groups),'Non-elevated Windows medium-integrity shell required');}requireCondition(process.version==='v26.15.1','Reviewed Node version required');
 for(const [name,h] of Object.entries(PINS))requireCondition(await fileHash(join(HERE,name))===h,`Verified file changed: ${name}`);
 requireCondition(await fileHash(opts.chrome)===opts.browserHash,'Chrome binary hash mismatch');
 const pkg=JSON.parse(await readFile(join(HERE,'node_modules/lighthouse/package.json'),'utf8'));requireCondition(pkg.version===POLICY.lighthouseVersion,'Wrong installed Lighthouse');
 const req=createRequire(join(HERE,'node_modules/lighthouse/package.json'));const puppeteer=(await import(pathToFileURL(req.resolve('puppeteer-core')).href)).default;
 const {default:lighthouse,desktopConfig}=await import('lighthouse');
 const parent=await realpath(process.env.RUNNER_TEMP||tmpdir());requireCondition(parent!==ROOT&&!safePath(ROOT,parent),'Evidence must be outside candidate');const out=await mkdtemp(join(parent,'rr-lh-'));let server;
 try{let base;if(opts.scope==='synthetic'){base=join(out,'fixture');await mkdir(base);await writeFile(join(base,'index.html'),FIXTURE);await writeFile(join(base,'robots.txt'),'User-agent: *\nAllow: /\n');}else{requireCondition(process.env.GITHUB_ACTIONS==='true','Public preview currently limited to reviewed CI checkout');requireCondition(execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim()===opts.commit,'Checkout mismatch');base=join(ROOT,'dist');}
 const files=await inventory(base);const buildSha256=sha(JSON.stringify(files));await json(join(out,'build-inventory.json'),files);await json(join(out,'scope.json'),{scope:opts.scope,commit:opts.commit,browserVersion:opts.browserVersion,browserHash:opts.browserHash,buildSha256,node:process.version,platform:process.platform,environment:{arch:arch(),release:release(),cpu:cpus()[0]?.model,logicalCpus:cpus().length,runnerImage:process.env.ImageVersion||null},start:new Date().toISOString(),notice:'Baseline establishment only. No release approval.'});
 server=await startServer(base);const environmentId=sha(JSON.stringify([platform(),arch(),release(),cpus()[0]?.model,cpus().length,process.env.ImageVersion||'local',opts.browserHash]));const configSha256=sha(JSON.stringify([PINS,await fileHash(fileURLToPath(import.meta.url))]));const groups=[];let hold=false;
 for(const route of ROUTES[opts.scope])for(const profile of POLICY.profiles){const identity={mode:opts.scope==='synthetic'?'synthetic':'local',origin:ORIGIN,route,profile,lighthouseVersion:POLICY.lighthouseVersion,browserVersion:opts.browserVersion,nodeVersion:process.version,platform:process.platform,environmentId,configSha256,cachePolicy:'cold-fresh-profile',indexApplicability:'intentional-noindex',noindexReason:NOINDEX,commitSha:opts.commit,buildSha256};const dir=join(out,`group-${groups.length+1}`);await mkdir(dir);const runs=[];for(let n=1;n<=4;n++){if(runs.filter(r=>r.status==='valid').length===3||runs.filter(r=>r.status==='invalid').length>1)break;const runDir=join(dir,`run-${n}`);await mkdir(runDir);runs.push(await runAttempt({opts,identity,dir:runDir,base,lighthouse,desktopConfig,puppeteer}));}const group={identity,runs,noindexApplicability:{auditId:'is-crawlable',reason:NOINDEX,deterministicChecksPassed:runs.filter(r=>r.status==='valid').length===3&&runs.filter(r=>r.status==='valid').every(r=>r.keyPathsPassed),evidenceRef:'page-proof.json per valid attempt'}};const gate=evaluateGroup(group);await json(join(dir,'group.json'),group);await json(join(dir,'gate.json'),gate);groups.push({route,profile,status:gate.status,holds:gate.holds.map(x=>/^[A-Z_]+$/.test(x)?x:'INCOMPLETE_EVIDENCE'),summary:gate.summary?{scores:gate.summary.scores,metrics:gate.summary.metrics,validRuns:gate.summary.validRuns,invalidRuns:gate.summary.invalidRuns}:null});if(gate.status!=='NUMERIC_PASS_ONLY')hold=true;}
 requireCondition(sha(JSON.stringify(await inventory(base)))===buildSha256,'Build changed during measurements');await json(join(out,'summary.json'),{groups,finished:new Date().toISOString(),releaseClearance:false});console.log(JSON.stringify({scope:opts.scope,groups,releaseClearance:false,rawEvidence:process.env.GITHUB_ACTIONS==='true'?'ephemeral; not archived':'local private directory'},null,2));if(hold)process.exitCode=1;
 }finally{if(server)await new Promise(ok=>{server.close(ok);server.closeAllConnections();});const members=await inventory(out);await json(join(out,'manifest.json'),members);if(process.env.GITHUB_ACTIONS!=='true')console.log('Private evidence directory: '+out);}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){main().catch(e=>{console.error('RR-LH: stopped on failed or incomplete prerequisite/collector evidence. No release clearance.');if(process.env.GITHUB_ACTIONS!=='true')console.error(String(e.message));process.exitCode=1;});}
