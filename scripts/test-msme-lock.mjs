import assert from 'node:assert/strict';
import {cpSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {load} from './html-dom.mjs';
import {testSearch} from './test-search.mjs';

const route='tools/msme-interest-calculator/index.html';
const marker=/msme-form|msme-result|invoice-template|rule-and-ratio-msme-estimate\.csv|Maximum interest duration is 100 years|Invoice references must be unique and nonempty|Select payment appropriation:|Payment exceeds selected available balance for|Missing bank-rate coverage from/;
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);}
export function assertMsmeLock(dir){
 const $=load(readFileSync(join(dir,route),'utf8'));
 assert.equal($('[data-msme-locked]').length,1);
 assert.match($('title').text(),/Premium Coming Soon/i);
 assert.match($('meta[name="description"]').attr('content'),/currently unavailable/i);
 assert.match($('meta[name="robots"]').attr('content'),/noindex/);
 assert.equal($('main form, main template, #msme-csv, #msme-result').length,0);
 assert.ok(!existsSync(join(dir,'scripts/fixtures/msme-interest-calculator.astro')));
 for(const file of walk(dir)){
  if(/\.(html|[cm]?js|map|json|astro)$/i.test(file)){
   assert.doesNotMatch(readFileSync(file,'utf8'),marker,'Executable MSME estimator marker in public artifact: '+file);
  }
 }
 for(const name of ['sitemap.xml','rss.xml','llms.txt'])if(existsSync(join(dir,name)))assert.doesNotMatch(readFileSync(join(dir,name),'utf8'),/\/tools\/msme-interest-calculator\//);
 console.log('MSME public-build lock passed: route metadata, no form/templates, executable-marker scan and external discovery exclusion.');
}

export async function testIsolatedMsmeFixture(){
 const workspace=mkdtempSync(join(tmpdir(),'rr-msme-fixture-'));
 try{
  // No git checkout, credentials, production output, or deployment configuration is copied.
  for(const path of ['src','public','astro.config.mjs','package.json','tsconfig.json'])cpSync(resolve(path),join(workspace,path),{recursive:true});
  cpSync(resolve('scripts/fixtures/msme-interest-calculator.astro'),join(workspace,'src/pages/tools/msme-interest-calculator.astro'));
  const modules=resolve('node_modules');
  symlinkSync(modules,join(workspace,'node_modules'),'junction');
  const astroBin=JSON.parse(readFileSync(join(modules,'astro/package.json'),'utf8')).bin.astro;
  assert.ok(astroBin,'Installed Astro CLI not found');
  const result=spawnSync(process.execPath,[join(modules,'astro',astroBin),'build'],{cwd:workspace,stdio:'inherit',env:{...process.env,PUBLIC_RR_INDEXING:'false',PUBLIC_RR_SITE_URL:'',PUBLIC_RR_ACCOUNT_LINKS:'false',PUBLIC_RR_ACCOUNT_ORIGIN:''}});
  if(result.error)throw result.error;
  assert.equal(result.status,0,'Isolated calculator fixture build failed');
  const dist=join(workspace,'dist');
  assert.match(readFileSync(join(dist,route),'utf8'),/id="msme-form"/);
  await testSearch({distDir:dist,msmeFixtureOnly:true});
  console.log('Isolated MSME calculator fixture: original functional browser regressions passed.');
 }finally{rmSync(workspace,{recursive:true,force:true});}
 // The ordinary dist is never replaced by fixture output.
 assertMsmeLock('dist');
}
