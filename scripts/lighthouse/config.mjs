// RR-LH-001 v1.0 — pure policy, no filesystem/network side effects.
export const POLICY = Object.freeze({
  version: 'RR-LH-001-v1.0', lighthouseVersion: '13.9.0',
  profiles: Object.freeze(['mobile', 'desktop']), validRuns: 3,
  maxInvalidRuns: 1, maxPilotRoutes: 2,
  minimum: Object.freeze({ performance: 0.95, accessibility: 1, bestPractices: 1, seo: 1 }),
  maximum: Object.freeze({ lcp: 2500, cls: 0.10, tbt: 200, fcp: 1800, speedIndex: 3400 }),
  hard: Object.freeze({ performance: 0.90, lcp: 4000, cls: 0.25 }),
  spread: Object.freeze({ performance: 0.05, lcpFraction: 0.20 }),
  regression: Object.freeze({ performance: 0.05, lcp: [200, 0.10], tbt: [50, 0.20], cls: 0.02, fcp: [200, 0.10], speedIndex: [200, 0.10] })
});
export const SCORE_KEYS = Object.freeze(['performance','accessibility','bestPractices','seo']);
export const METRIC_KEYS = Object.freeze(['lcp','cls','tbt','fcp','speedIndex']);
// Compare only matching environments. Commit/build digests are recorded separately,
// because an accepted baseline and a candidate may have different content.
export const MATCH_KEYS = Object.freeze(['mode','origin','route','profile','lighthouseVersion','browserVersion','nodeVersion','platform','environmentId','configSha256','cachePolicy','indexApplicability']);
export const SHA256 = /^[a-f0-9]{64}$/i;
export const SHA1 = /^[a-f0-9]{40}$/i;
// Narrow initial route policy. Explicit approval of an exact route inventory is
// required by the collector; no implicit permission for arbitrary site paths.
export function validateRoute(entry, mode) {
  if (!entry || typeof entry.path !== 'string' || !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/.test(entry.path)) throw new Error('Invalid route');
  if (!['local','live','synthetic'].includes(mode)) throw new Error('Invalid mode');
  if (!['indexable','intentional-noindex'].includes(entry.indexApplicability)) throw new Error('Missing index applicability');
  if (mode === 'synthetic' && entry.path !== '/') throw new Error('Synthetic mode only permits root fixture');
  if (entry.indexApplicability === 'intentional-noindex' && !(typeof entry.noindexReason === 'string' && entry.noindexReason.trim())) throw new Error('Explicit noindex rationale required');
  return entry;
}
