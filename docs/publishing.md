# RR-008/009 — Publishing workflow

## Content
Each Markdown file in src/content/articles is one article or case analysis. Files are public in GitHub even if draft:true, so never store sensitive/unpublished confidential material. Drafts are excluded from generated pages and lists. Do not publish raw AI output.

Required to publish: title, description, stable lower-case hyphenated slug, type, recognized area slugs (src/data/areas.ts), jurisdiction, author, named human reviewer, actual publishedAt/reviewedAt dates (not future), at least one verified primary source, and draft:false. Sources contain title, url (HTTP/S), kind (primary/secondary) and optional pinpoint. The schema checks metadata presence, not legal accuracy or genuine review. The editor must verify all claims and links before changing draft to false.

Types map to canonical route families: news -> /news/, judgment -> /judgments/, legislation -> /bare-acts/, procedure -> /procedures/, research -> /research/, education -> /education/, institution -> /institutions/. Stable article path is /section/slug/. Do not change the slug/type of a published entry without a redirect plan. Duplicate published paths fail the build. Related reading is based on shared subject tags (excluding general); no links to drafts.

## Judgment articles
Use type: judgment and judgment: {caseName, court, decisionDate, citation or caseNumber, judgmentUrl, optional bench array and disposition}. judgmentUrl must also be an explicit primary source. Use an official or reliably authenticated judgment text; verify case details, reporting restrictions, precedential status and subsequent treatment. No invented citations or decisions. Suggested Markdown H2 headings: Background and facts; Issues; Arguments (if relevant); Decision and reasoning; Ratio decidendi; Practical implications. Distinguish holding, obiter and editorial commentary.

## Article structure
Use H2 and H3 headings (page H1 comes from title). Link important propositions to primary sources with paragraph/section references in text and source pinpoint fields. Sources appear at the end, with kind clearly marked. The layout shows author, reviewer, dates, subject labels, contents and related articles. Include corrections and changes in the article and update the review date truthfully; formal corrections register is still pending.

## Workflow
1. Prepare Markdown from verified sources.
2. Set draft:true until reviewed. Complete author/reviewer and dates only when accurate.
3. Human legal reviewer checks legal accuracy, current law, jurisdiction, privacy and reporting restrictions.
4. Set draft:false; run npm run build and npm run test:publishing. Review the built article, index and references.
5. Create a scoped candidate branch and pull request; CI repeats the build and tests. Never push an article directly to main or enable auto-merge without owner approval. Production Pages automatically builds main; obtain explicit release approval before merging. Confirm the exact candidate and retain the previous deployment for rollback.
6. After guarded release, independently verify the canonical article, byline, sources, images, indexability, sitemap, RSS, and related links. Record the article URL, review date, approved candidate SHA, deployment ID, verification results and any separately approved indexing receipt. Stop at dependent approval gates; do not submit indexing or IndexNow without separate authorization.

Use docs/templates/article.md and docs/templates/judgment.md as non-content examples. As of 21 December 2026, the public production site is open with two live reviewed MSME articles. Staging stays protected and noindex. Direct publishing is the active content-first workflow; Studio, portal and subscription expansion are deferred, not removed. Legal review and image approval remain mandatory. Never invent publication times or image licensing information to satisfy an optional search warning.

## Statutory references
Optional front matter statuteRefs links to the statutory library, with act and optional provision slugs. Published references must resolve; see docs/statutory-library.md. The source list remains mandatory and separate.

## Advanced judgment records
Optional judgment fields: equivalentCitations (array, excluding primary citation), benchStrength (positive integer; must agree with coram if both supplied), decisionKind (judgment/order/reference-order/interim-order), treatments (array). A treatment is an outgoing record from the decision doing the treating. It requires relation, targetCase, targetSlug (reviewed internal judgment) or targetUrl (authenticated external judgment), issue, pinpoint in the treating judgment, explanation; targetDecisionDate required for external-only cases. The treating judgment's own judgmentUrl is evidence; no unsupported generic status badge. Supported relations: cited, followed, relied-on, distinguished, explained, approved, overruled, partly-overruled, doubted, referred-to-larger-bench. The last describes an issue-specific referral; it is not overruling. Internal records are checked for target existence, chronology, self-links and optional matching source URL/date. The site derives incoming treatment from published records only. Absence of treatment is not proof of good law; no exhaustive citator or automated status inference. Verify each relation and pinpoint from the original judgment and check subsequent law. The judgments directory filters reviewed case analyses by court, decision year and case name/citation; filters are progressive enhancement and not a full-text search replacement.

## Local editorial desk (RR-015H.1)
Use the local inventory, source checklist and hash-bound review workflow in [editorial-review.md](editorial-review.md). It prepares candidates outside site content; manual publication and existing build validation remain required. Draft files in the public repository are not confidential.


## Direct publishing pilot receipt (21 December 2026)

The owner-approved Section 15 pilot was published via PR #89 and verified on production at https://ruleandratio.in/education/msmed-act-section-15/. PR #90 corrected title and masthead alt findings; exact candidate and main CI succeeded and live Bing inspection reports no SEO/GEO issues. Google and Bing indexing requests were separately approved and accepted; actual indexation pending (both discovered). Google sitemap processed 13 URLs successfully. See [Issue #88](https://github.com/MrLluminati/ruleandratio/issues/88#issuecomment-7915964856) for release and indexing receipts. Use this as the first direct-publication pilot, retaining the review and approval workflow above; no automatic IndexNow or new indexing submissions without authorization.

## RR-CITE v1.0

For citation profiles, scholarly note metadata, grouped compatibility and print boundaries, see [RR-CITE authoring and acceptance](rr-cite-v1.md). Existing references and historical reviews must not be silently migrated. Run citation regression tests as part of the existing publishing and editorial suite.
