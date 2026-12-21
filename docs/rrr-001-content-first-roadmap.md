# RRR-001 — Content-first roadmap and launch audit

Date: 2026-12-21 (IST). Owner-approved strategic direction; implementation requires separately scoped approval. This document supersedes the *priority order* of the historical RR roadmap, not its implementation history or security requirements.

## Decision
Rule & Ratio is an independent Indian legal publication. Publish directly through reviewed static GitHub content, attract organic readers, then pursue advertising (AdSense first; alternatives evaluated only when needed). Preserve Studio, staff/member Workers, D1, R2, Auth0, Access, release receipts, catalogue and subscription/billing code. Suspend further portal, catalogue, premium and Razorpay development; no deletions, infrastructure shutdown, credentials changes or database migrations. Resume Studio when editorial workload warrants it; resume subscriptions when there is established readership and a validated premium offering. Keep professional-conduct clearance and publisher approval as advertising release gates; do not solicit legal work or blur the distinction from Chambers of AK.

## Verified repository baseline
- Main baseline `60de281d24222f4f9610a0aa213ce5d712bd0656`; [PR #85](https://github.com/MrLluminati/ruleandratio/pull/85) merged 10 Dec 2026. Build success on head `add83f53539fd0422ed0f3824f710e7e952d0394` and merge SHA push. Open PR search returned zero before this documentation update.
- Phase D.4 (#84) and D.5 (#85) merged. D.5 is implementation-complete; live deployment/acceptance and independent catalogue acknowledgements are not established. Preserve all prior protections and runbooks. PRs #75–84 include staging activation, receipt verification, member collection and sync work; merge does not prove live deployment.
- Existing architecture roadmap is in [architecture.md](architecture.md); [publishing.md](publishing.md), [editorial-review.md](editorial-review.md), [search-seo.md](search-seo.md) and [deployment.md](deployment.md) describe reusable mechanisms. Several legacy pre-launch statements and disabled-index defaults are not evidence of live settings. README's original no-articles statement is stale relative to historical publication work; inventory and live article readback remain required.
- Astro static build, Markdown collection at `src/content/articles`, Pagefind, media integrity and SEO post-build checks exist. package.json currently declares Astro 7.4.13; architecture's Astro 6 statement is historical. Use current lockfile and designated runtime; do not change stack for this pivot.

## Initial evidence and gaps (before approved launch changes; superseded by the dated reconciliation below)
| Area | Repository finding | Live status / action |
|---|---|---|
| Public access | Static homepage and article routes; public verification previously used scoped Cloudflare Access service authorization | CRITICAL: anonymous homepage browser navigation encountered Cloudflare Access origin and security gate prevented inspection; web retrieval of homepage/robots also failed. Do not bypass. Confirm actual hostname/path policies, DNS, Pages configuration, responses and redirects with authorized operator. No public 200 or bot access established. |
| Publishing | `src/content.config.ts`, `src/lib/publications.ts`, `docs/publishing.md`: reviewed Markdown, stable slugs, primary sources, draft filtering, typed judgment/news metadata, static routes | Existing direct process viable; first pilot must prove public build/release and image handling independently of member/Studio. Exact article inventory and deployed version not confirmed. |
| SEO | `src/lib/site.mjs` and BaseLayout: indexing requires confirmed HTTPS origin, eligible pages, noindex overrides; scripts/seo.mjs produces `sitemap.xml`, `rss.xml`, robots allowing all; excludes noindex pages; verifies canonical/meta/JSON-LD/social images | Verify actual PUBLIC_RR_SITE_URL=https://ruleandratio.in, PUBLIC_RR_INDEXING=true only upon explicit launch approval; keep previews noindex. Verify HTTP status, X-Robots-Tag, canonical, sitemap/RSS and redirect behavior. No evidence of current GSC/BWT properties or indexed counts; web search returned no results, not proof of zero indexing. |
| AI | Generated robots is wildcard Allow, no explicit crawler-specific rules; no Cloudflare edge configuration established | Review robots layering, WAF, AI Crawl Control, bot behaviors, managed robots and Access. Search and training have different purposes. |
| Structured data | BaseLayout emits WebSite, Article/NewsArticle with author type/name, dates, publisher and genuine article image, and BreadcrumbList when indexable; social cards exist | Validate real output; add genuine author profile and URL where justified, truthful reviewer information, publisher identity and dates. No invented credentials or unsupported schema. |
| Reader engagement | ArticleLayout has contents, byline/reviewer, dates, headings, primary sources, topic hubs, related articles. Masthead has mobile dialog and account link flag. | Test accessibility, mobile navigation, performance (LCP/INP/CLS), related links and search on actual public pages. Prioritize useful content rather than artificial length or page splits. |
| Ad readiness | About and editorial-policy exist but contain pre-launch wording; footer omits contact/privacy links. Expected contact.astro/privacy.astro paths not found; alternate paths not ruled out. No analytics/ad setup confirmed. | Verify policy inventory, real contact channel, privacy/cookies/consent, terms/disclaimer, corrections policy, genuine author profiles and no thin/empty monetized routes. Confirm professional-compliance clearance before applying. |

## P0: public access and release safety
1. Operator reviews Cloudflare Zero Trust Access applications covering apex/www, Pages and protected staff/member/staging hosts. Confirm exact matching host/path scopes. Do not remove Access globally, expose admin/staging, weaken authentication, or send private service tokens to public crawlers.
2. Propose public-read configuration for intended production HTML, robots, sitemap, RSS, images and CSS/JS, separate from protected routes. Review WAF and bot protections. Preserve security for unpublished material, staging, private R2 and member/staff endpoints. No user-agent-only security bypasses.
3. On a separately approved change, verify uncookied public HTTPS access at canonical URLs and representative article/media assets; verify noncanonical redirects and private endpoints still require authentication. Check live Pages provenance and production build settings, not only CI fixtures. Record exact candidate SHA, response evidence and rollback plan.

## Direct publishing standard
Use existing Markdown schemas, templates and local hash-bound review mechanisms as appropriate; no dependence on Studio, private catalogue writes or billing. Prepare privately; the repository is public even for draft:true. Verify current statutes, commencement, jurisdiction, actual orders/judgments, precedential treatment, citations and pinpoints, privacy/reporting restrictions, original analysis and meaningful practical information. Use real author/reviewer and dates. No automatic submission or publication of raw AI output; human approval binds exact text and image assets.

Pilot one article with stable slug and category, source list, SEO title/description, genuinely useful contextual links and verified media (existing derivative/hash rules; do not bypass); run build, publishing tests and required CI, verify draft exclusion and exact candidate. Review release configuration and preserve existing production safeguards, then request separate approval for publication/deployment; verify live canonical HTML, assets, sitemap, RSS and internal links. Document release and rollback. Batch independent drafting but not dependent approval gates. User prefers asynchronous execution: trigger authorized work and stop, check on request rather than poll.

Daily capacity: up to 10 manual GSC indexing requests per day subject to actual quota, not a quota entitlement or article minimum. Prioritize newly published or materially updated canonical URLs, reserve capacity if needed, request only after live verification and explicit indexing authorization; maintain dated URL/submission/status log. Sitemap discovery continues without manual requests. IndexNow is a separately approved, post-release, deduplicated Bing notification integration; not a Google indexing mechanism. Never promise indexing, ranking, AI citations, ad approval or revenue.

## AI/search access policy to approve before configuration
| Platform | Desired public discovery | Separate policy |
|---|---|---|
| Google Search | Googlebot; verified Search Console ownership, sitemap and URL inspection | Verify Search generative AI setting for AI Overviews/AI Mode. |
| Gemini | Google Search discoverability and relevant non-Search grounding | Google-Extended is a product token (not distinct crawler), affects non-Search grounding and training; decide owner preference explicitly before configuring. |
| Bing | Bingbot; verified Webmaster Tools property, sitemap, IndexNow after approval | Bing AI reporting where available. |
| ChatGPT | OAI-SearchBot and legitimate ChatGPT-User requests | GPTBot training choice separate; no change approved here. |
| Claude | Claude-SearchBot and legitimate Claude-User requests | ClaudeBot training choice separate. |
| Perplexity | PerplexityBot and legitimate Perplexity-User retrieval | Verify official ranges/edge recognition as appropriate. |
| AdSense | Legitimate Mediapartners-Google and site review access when eligible | No ads/account enrollment until compliance and owner approval. |

Test reachable public HTML (not login/challenge), robots rules, canonical, noindex and edge behavior, using verified crawler identities/logs/dashboard evidence rather than assuming a spoofed UA proves access. Track real GSC/BWT visibility; monitor AI referrals/citations as available. Do not weaken security for private hosts. No mandatory llms.txt or AI-specific schema for Google; optional experiment only after essentials.

## Active roadmap (RRR identifiers)
| ID | Deliverable | Priority/status |
|---|---|---|
| RRR-001 | Repo audit, strategy, evidence/gaps, docs-only roadmap | Repo and public launch audit recorded; PR review pending |
| RRR-003 | Freeze portal/paid expansion and preserve infrastructure | Approved policy; no destructive change |
| RRR-016/017 | Public access recovery and AI/Cloudflare policy review | Apex bypass verified; crawler reconciliation remains P0 |
| RRR-002 | Direct publishing pilot, CI/release and rollback checklist | P1; direct workflow documentation prepared; new pilot pending |
| RRR-004 | Hide unfinished member navigation using PUBLIC_RR_ACCOUNT_LINKS opt-in; review empty/planned public hubs | P1; preserve routes/protections |
| RRR-005/006/020 | Reuse templates/taxonomy; human legal and editorial quality gate (proposed 90/100, material errors block regardless) | P1 |
| RRR-007/013/018 | Production canonical, robots, sitemap, structured data, redirects validation | Production indexing deployed; canonical, sitemap, RSS and www redirect verified; robots delivery and optional schema warnings open |
| RRR-008/014 | Verify GSC and Bing Webmaster Tools, submit sitemap only with approval | P1 |
| RRR-011/019 | Complete trust/policy pages and author/reviewer identity | P1 |
| RRR-010/021/022 | Mobile and reader experience, Pagefind, TOC, meaningful internal links and performance | P1 |
| RRR-009/023 | Privacy-aware analytics, search/AI referral metrics with baseline | P1 |
| RRR-012 | Consistent direct publishing and legal topic clusters | P1 after pilot; quality > quantity |
| RRR-015 | IndexNow post-verification notifications | P2, separate approval before activation/submission |
| RRR-024 | AdSense readiness and application; evaluate other ad networks if needed | P2 after compliance and site/content readiness, separately approve application and ad integration |
| RRR-025 | RSS verification (already implemented) | Live verified: one article |
| RRR-026 | Optional llms.txt experiment | P3 only if worth effort |

Social distribution planned after reliable publishing, with no unsolicited automated posts. Continue original RR roadmap only on explicit reactivation; do not claim deferred milestones completed. Initial content cluster: Indian MSME eligibility (including traders), registration timing, limitation, interest, procedure, jurisdiction, challenge, deposit, execution; each topic needs source verification and search-intent review. Expand commercial/arbitration and other legal subjects based on demand. Avoid near-duplicate material across Rule & Ratio and Chambers of AK.

## Advertising and metrics
AdSense application readiness: original useful content, sufficient depth and complete navigation, transparent publisher and author details, privacy and applicable consent including approved CMP where required, professional-conduct clarity, policy-compliant ad placements, real owner-approved ads.txt seller details when available (never fake), no accidental clicks/intrusive interstitials, no ads on thin/utility/error pages. A proposed 20–30 substantive articles is an internal readiness checkpoint, not a provider eligibility threshold. Evaluate alternatives on terms, India traffic, payout, performance/privacy and net revenue, no upfront spend unless approved. Track indexed canonical URLs, impressions, clicks, engagement time/pages per session, return visits, CWV, viewability, page RPM and actual costs/revenue. Engagement is not a direct revenue guarantee.

## Acceptance and next decision
RRR-001 repository/documentation review is complete subject to PR review. The post-launch evidence below supersedes the initial blocked state. Next: reconcile the crawler conflict, verify production robots delivery, and start the reviewed direct publishing pilot. GSC/BWT ownership and actual index counts, AdSense account/approval and compliance clearance remain unverified. Do not mark live readiness complete before real evidence.

## Official guidance reviewed
- Google search AI: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- Google-Extended: https://developers.google.com/crawling/docs/google-extended
- OpenAI bots: https://developers.openai.com/api/docs/bots
- Claude bots: https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
- Perplexity crawlers: https://docs.perplexity.ai/docs/resources/perplexity-crawlers
- Bing IndexNow: https://www.bing.com/webmasters/help/indexnow-0z209wby
- Cloudflare AI policies: https://developers.cloudflare.com/bots/additional-configurations/block-ai-bots/ and https://developers.cloudflare.com/ai-crawl-control/configuration/ai-crawl-control-with-bots/
- AdSense readiness: https://support.google.com/adsense/answer/7299563 and https://support.google.com/adsense/answer/7584263
- AdSense required privacy disclosures: https://support.google.com/adsense/answer/1348695

## 2026-12-21 post-launch reconciliation (IST)

- RRR-016: owner approved exact apex-only `RR - Public Website Access` Bypass Everyone policy in `RR - Production Website`. Browser homepage and article readback successful; private-development public-staging, account-staging and www grouping, editorial-staff Access, Pages preview and production-verification applications remain intact. Enabled `WWW to non-WWW` zone rule is a dynamic permanent 301 preserving paths and queries; tested article URL redirected correctly, so no need to remove www from the private group.
- RRR-007/013: `PUBLIC_RR_SITE_URL=https://ruleandratio.in` confirmed; production `PUBLIC_RR_INDEXING=true` approved and configured; preview `false` preserved. Exact main SHA `60de281d24222f4f9610a0aa213ce5d712bd0656`, [CI run](https://github.com/MrLluminati/ruleandratio/actions/runs/48576846506), [Cloudflare deployment](https://dash.cloudflare.com/dd1f027f6ec1fecff734b6f69b7b9579/pages/view/ruleandratio/9374a864-3d89-467f-85c2-126ff1c5229e) succeeded at 09:11 IST. Browser checks observed homepage and reviewed MSME article index/follow, self-canonical, WebSite/Article/BreadcrumbList JSON-LD; sitemap 12 entries, RSS one published article. robots.txt live readback lacked Sitemap declaration although build generator already includes it when indexing=true; investigate deployed artifact/cache/edge before making a change. Independent web retrieval failed; cause not established.
- Google [Rich Results Test](https://search.google.com/test/rich-results/result?id=3lkYYzTYJpA_ydurlZgjSg) at 12:43 IST: Google Inspection Tool smartphone fetch successful, crawl and indexing allowed, 3 valid items, 0 critical issues, 7 optional warnings (author URL, publication datetime/timezone, image creator/copyright/license/acquireLicensePage). This is not a real indexing submission or assurance of inclusion. Fix supported fields and preserve date-only and image rights uncertainty rather than fabricate. Source-code work requires exact candidate CI and separately approved release.
- RRR-017: dashboard zone temporary migration block disabled; Bot Fight Mode and AI Labyrinth off, Browser Integrity Check on; observed Search Allow, Agents Allow, Training Block. Owner independently confirmed same policy. ChatGPT-User/OAI-SearchBot, Claude-User/Claude-SearchBot and Perplexity-User/PerplexityBot switches not blocked; Gemini Tasks allowed. GPTBot and ClaudeBot blocked. Googlebot/BingBot individual toggles showed locked Block despite general Search Allow; seven-day Googlebot stats 1 allowed, 2 unsuccessful. Live Google Inspection Tool passed; ordinary Googlebot/BingBot and actual AI retrieval remain unverified. Do not interpret a dashboard setting as actual crawler retrieval or change the training setting. No security controls weakened in subsequent audit.
- RRR-002: use direct reviewed Markdown workflow, prepare exact article/media and review evidence, scoped PR and CI, owner-approved main merge/production release, independent readback, then separate authorized indexing. Hold Studio, account/member and paid features; no deletion or database migrations. Daily indexing capacity depends on actual Search Console quota. Start content cluster after pilot; complete trust pages, quality and publisher compliance before ad application. No GSC or IndexNow submissions made.
