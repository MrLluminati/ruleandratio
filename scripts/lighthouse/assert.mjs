import { POLICY, SCORE_KEYS, METRIC_KEYS, MATCH_KEYS, SHA256, SHA1, validateRoute } from './config.mjs';

// Compare finite JS numbers as decimal rationals to avoid floating-point
// subtraction at exact threshold boundaries; never round raw values to pass.
function dec(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error('Invalid numeric value');
  const [m,e='0'] = String(n).toLowerCase().split('e');
  const [a,b=''] = m.split('.');
  let v = BigInt(a + b), p = b.length - Number(e);
  if (p < 0) { v *= 10n ** BigInt(-p); p = 0; }
  return [v,p];
}
const align = (a,b) => { const p=Math.max(a[1],b[1]); return [a[0]*10n**BigInt(p-a[1]),b[0]*10n**BigInt(p-b[1]),p]; };
const sub = (a,b) => { const [x,y,p]=align(a,b); return [x-y,p]; };
const mul = (a,b) => [a[0]*b[0],a[1]+b[1]];
const cmp = (a,b) => { const [x,y]=align(a,b); return x<y?-1:x>y?1:0; };
const differenceAtLeast = (a,b,d) => cmp(sub(dec(a),dec(b)),dec(d)) >= 0;
const relativeIncrease = (a,b,absolute,fraction) => differenceAtLeast(a,b,absolute) && cmp(sub(dec(a),dec(b)),mul(dec(b),dec(fraction))) >= 0;
const spreadAbove = (a,b,threshold) => cmp(sub(dec(a),dec(b)),dec(threshold)) > 0;
const median = xs => [...xs].sort((a,b)=>a-b)[1];
const nonempty = x => typeof x==='string' && x.trim().length>0;
const strings = x => Array.isArray(x) && x.every(nonempty) && new Set(x).size===x.length;
const finite = x => typeof x==='number' && Number.isFinite(x) && x>=0;
const unique = xs => [...new Set(xs)].sort();

function validateIdentity(i) {
  if (!i || MATCH_KEYS.some(k=>!nonempty(i[k]))) throw new Error('Incomplete environment identity');
  if (!POLICY.profiles.includes(i.profile) || i.lighthouseVersion!==POLICY.lighthouseVersion || i.cachePolicy!=='cold-fresh-profile' || !SHA256.test(i.configSha256)) throw new Error('Unapproved profile/tool/cache/config');
  validateRoute({path:i.route,indexApplicability:i.indexApplicability,noindexReason:i.noindexReason},i.mode);
  const o=new URL(i.origin);
  if (o.origin!==i.origin || o.username || o.password) throw new Error('Invalid origin');
  if (i.mode==='live' && o.protocol!=='https:') throw new Error('Live origin must be HTTPS');
  if (i.mode!=='live' && (o.protocol!=='http:' || o.hostname!=='127.0.0.1')) throw new Error('Local origin must be IPv4 loopback');
  if (!SHA1.test(i.commitSha) || !SHA256.test(i.buildSha256)) throw new Error('Missing commit/build identity');
}
function validateRun(r, i) {
  if (!r || !nonempty(r.id) || !['valid','invalid'].includes(r.status)) throw new Error('Invalid run identity/status');
  if (r.status==='invalid') {
    if (!nonempty(r.reason) || !nonempty(r.evidenceRef)) throw new Error('Invalid run lacks reason/evidence');
    return;
  }
  if (!r.identity || [...MATCH_KEYS,'commitSha','buildSha256','noindexReason'].some(k=>r.identity[k]!==i[k])) throw new Error('Run environment mismatch');
  const expected = new URL(i.route,i.origin).href;
  if (r.requestedUrl!==expected || r.finalUrl!==expected || r.httpStatus!==200 || r.pageVerified!==true || r.sandboxVerified!==true || r.coldProfile!==true) throw new Error('Run provenance, page or sandbox not established');
  if (!SHA256.test(r.jsonSha256) || !SHA256.test(r.htmlSha256) || !nonempty(r.evidenceRef)) throw new Error('Missing raw report evidence');
  if (SCORE_KEYS.some(k=>!finite(r.scores?.[k]) || r.scores[k]>1) || METRIC_KEYS.some(k=>!finite(r.metrics?.[k]))) throw new Error('Missing or invalid raw metrics');
  if (!strings(r.failedAudits) || !strings(r.seoFailedAudits) || r.seoFailedAudits.some(a=>!r.failedAudits.includes(a))) throw new Error('Missing or inconsistent failed-audit inventory');
  if (!strings(r.thirdPartyOrigins) || !finite(r.jsBytes) || !finite(r.imageBytes) || typeof r.keyPathsPassed!=='boolean') throw new Error('Missing regression evidence');
}

// Pure gate; no IO, browser, network, exception waiver or release authority.
// Input is a collector evidence contract, not proof that collector claims are true.
export function evaluateGroup(group, baseline=null) {
  const holds=[], qualifications=[];
  let summary=null;
  try {
    const i=group?.identity; validateIdentity(i);
    if (!Array.isArray(group.runs) || !group.runs.length || group.runs.length>POLICY.validRuns+POLICY.maxInvalidRuns) throw new Error('Invalid attempt count');
    for (const r of group.runs) validateRun(r,i);
    if (new Set(group.runs.map(r=>r.id)).size!==group.runs.length) throw new Error('Duplicate run ID');
    const runs=group.runs.filter(r=>r.status==='valid');
    const invalid=group.runs.length-runs.length;
    if (runs.length!==3 || invalid>1 || (invalid===1 && group.runs.at(-1).status!=='valid')) throw new Error('Exactly three valid runs required; at most one replacement');
    if (new Set(runs.map(r=>r.jsonSha256)).size!==runs.length) throw new Error('Duplicate raw JSON evidence');
    const scores=Object.fromEntries(SCORE_KEYS.map(k=>[k,median(runs.map(r=>r.scores[k]))]));
    const metrics=Object.fromEntries(METRIC_KEYS.map(k=>[k,median(runs.map(r=>r.metrics[k]))]));
    const perf=runs.map(r=>r.scores.performance), lcp=runs.map(r=>r.metrics.lcp);
    summary={scores,metrics,failedAudits:unique(runs.flatMap(r=>r.failedAudits)),thirdPartyOrigins:unique(runs.flatMap(r=>r.thirdPartyOrigins)),jsBytes:median(runs.map(r=>r.jsBytes)),imageBytes:median(runs.map(r=>r.imageBytes)),performanceRange:[Math.min(...perf),Math.max(...perf)],lcpRange:[Math.min(...lcp),Math.max(...lcp)],validRuns:3,invalidRuns:invalid};
    if (scores.performance<POLICY.minimum.performance || perf.some(x=>x<POLICY.hard.performance)) holds.push('PERFORMANCE_TARGET');
    for(const k of ['accessibility','bestPractices']) if(runs.some(r=>r.scores[k]!==1)) holds.push(k.toUpperCase()+'_TARGET');
    if(i.indexApplicability==='indexable') {
      if(runs.some(r=>r.scores.seo!==1 || r.seoFailedAudits.length)) holds.push('SEO_TARGET');
    } else {
      const approved=group.noindexApplicability;
      // Only the crawlability audit may be inapplicable; all other SEO failures hold.
      if(!approved || approved.auditId!=='is-crawlable' || approved.reason!==i.noindexReason || approved.deterministicChecksPassed!==true || !nonempty(approved.evidenceRef)) holds.push('NOINDEX_APPLICABILITY_UNVERIFIED');
      if(runs.some(r=>r.seoFailedAudits.some(a=>a!=='is-crawlable') || (r.scores.seo!==1 && !r.seoFailedAudits.includes('is-crawlable')))) holds.push('OTHER_SEO_FAILURE');
      qualifications.push('Raw SEO scores retained; only explicit crawlability applicability considered.');
    }
    for(const k of METRIC_KEYS) if(metrics[k]>POLICY.maximum[k]) holds.push(k.toUpperCase()+'_TARGET');
    if(lcp.some(x=>x>POLICY.hard.lcp)) holds.push('LCP_HARD');
    if(runs.some(r=>r.metrics.cls>POLICY.hard.cls)) holds.push('CLS_HARD');
    if(spreadAbove(Math.max(...perf),Math.min(...perf),POLICY.spread.performance) || cmp(sub(dec(Math.max(...lcp)),dec(Math.min(...lcp))),mul(dec(metrics.lcp),dec(POLICY.spread.lcpFraction)))>0) holds.push('UNSTABLE_RUNS');
    if(runs.some(r=>!r.keyPathsPassed)) holds.push('BROKEN_KEY_PATH');
    if(baseline!==null) {
      const b=baseline.identity;
      if(!b || MATCH_KEYS.some(k=>b[k]!==i[k]) || b.noindexReason!==i.noindexReason || baseline.accepted!==true || !nonempty(baseline.reference) || !SHA256.test(baseline.evidenceSha256)) holds.push('BASELINE_NOT_COMPARABLE_OR_ACCEPTED');
      else {
        const prev=evaluateGroup(baseline.group);
        if(prev.status!=='NUMERIC_PASS_ONLY' || !prev.summary || [...MATCH_KEYS,'commitSha','buildSha256','noindexReason'].some(k=>baseline.group.identity[k]!==b[k])) holds.push('BASELINE_EVIDENCE_INVALID');
        else {
          const p=prev.summary;
          if(differenceAtLeast(p.scores.performance,scores.performance,POLICY.regression.performance)) holds.push('REGRESSION_PERFORMANCE');
          for(const k of ['lcp','tbt','fcp','speedIndex']) if(relativeIncrease(metrics[k],p.metrics[k],...POLICY.regression[k])) holds.push('REGRESSION_'+k.toUpperCase());
          if(differenceAtLeast(metrics.cls,p.metrics.cls,POLICY.regression.cls)) holds.push('REGRESSION_CLS');
          if(summary.failedAudits.some(a=>!p.failedAudits.includes(a))) holds.push('NEW_FAILED_AUDIT');
          if(summary.thirdPartyOrigins.some(a=>!p.thirdPartyOrigins.includes(a))) holds.push('NEW_THIRD_PARTY');
          if(summary.jsBytes>p.jsBytes || summary.imageBytes>p.imageBytes) holds.push('ASSET_INCREASE_REVIEW');
        }
      }
    } else qualifications.push('No accepted comparable baseline supplied; baseline-establishment use only.');
    qualifications.push('Numeric gate only; manual, provenance, cost, privacy, legal and release gates remain separate.');
    return {status:holds.length?'HOLD':'NUMERIC_PASS_ONLY',holds:unique(holds),qualifications,summary};
  } catch(e) { return {status:'INCOMPLETE',holds:[String(e.message)],qualifications:['No acceptance from incomplete evidence.'],summary:null}; }
}
