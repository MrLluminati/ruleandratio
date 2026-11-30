# RR-017 — Editorial publishing integration

## Architecture review (RR-017.1)

Existing systems, verified in main at bf1d077:

- Public website: Astro file-based article/statute content collections in src/content.config.ts, with schema validation, explicit reviewer and primary-source requirements for publication. Public build, search indexing and publishing tests are already in place.
- Hosted private editorial workspace: studio/editorial-workspace.mjs, Cloudflare Access staff identity and a separate D1 database. Draft creation, immutable revisions, document assignments, legal review, evidence notes, explicit owner self-review acknowledgement, stale revision protection, approval reopening, audit events and approved candidate export already exist. Candidate export does not publish.
- Local editorial tools: scripts/editorial.mjs and scripts/editorial-cms.mjs provide local review/prepare workflows, candidate output and manual release. They should not be confused with the hosted staff workspace.
- Private member workspace: studio/member-workspace.mjs, member D1 catalogue and private premium body tables, separate Auth0 identity. Premium body is read only with the active session and valid entitlement predicates. Sandbox billing is independent of editorial authority.

## Proposed next implementation sequence

1. RR-017.2: define release contract, content identity, slug/path collision rules, publication target and provenance. Build on existing approved candidate export rather than duplicate editorial approvals.
2. RR-017.3: public release bridge: produce reviewed publication candidate for GitHub branch/PR and verify build/CI, with explicit operator approval. Do not give the public website or member Worker repository write credentials. Approval is not deployment. Record immutable revision/review binding and deployed commit evidence.
3. RR-017.4: member catalogue synchronization for deployed public publications. Keep public catalogue metadata separate from premium body; prevent stale/withdrawn items from exposing private content.
4. RR-017.5: explicitly approved premium-only releases to member D1 using a constrained release process. Never send premium body or confidential drafts into public repository/build/search artifacts. Define separation of staff and member DB credentials and audit trail.
5. RR-017.6: controlled scheduling, withdrawal and corrections. Define rollback/revocation and explicit reapproval for changed content.
6. RR-017.7–8: full staging verification: correct publication provenance, stale approval rejection, cross-role isolation, deployment confirmation, private access and public indexing checks.

Release bridge decisions are proposals, not implemented publication routes. No automatic GitHub writes, production releases or paid billing changes are enabled by this phase.

## Member workspace visual refresh

Member UI shares the public site's navy (#08223D), gold (#C99B2B), editorial serif and system sans-serif identity. A private responsive sidebar, active navigation, membership hero, dashboard metrics, structured research/collection/profile cards, billing plan and status presentation, and a styled checkout entry are implemented in static server-rendered markup. Guest access errors use a separate uncluttered view. No JS, fonts, images or third-party assets added to member shell. Existing Razorpay checkout script and CSP remain unchanged; existing form Origin checks, SQL predicates, no-store headers and billing behavior remain unchanged. Sign-out remains on the dashboard to preserve the scoped logout CSP. Browser tests exercise responsive layouts and existing profile/logout flows; live visual verification remains required. No new migrations or flags for this visual change.

## RR-017.1B — second member UI iteration

The first deployed layout was considered insufficiently polished. Replace the dark sidebar and generic text monogram with a light navigation surface and inline copies of the existing public monogram and wordmark. Provide an account identity chip, dark navy/gold editorial membership hero, real catalogue and saved-item counts, recent owned bookmarks, quick actions, profile identity panel, title/access-filtered catalogue (100 matched published metadata records maximum), and responsive payment history. The filter is a parameter-bound GET over published metadata only; it does not search or return private bodies. Dashboard recent bookmarks are restricted by authenticated member and published status. Existing checkout/cancellation forms, session/entitlement predicates, no-store policy and provider scripts are not changed. The public logo copies should be updated if source assets change. Desktop/mobile inspection and opt-in Chromium tests are still required. No database migrations, config changes or new dependencies. Auth0-hosted Universal Login and Razorpay-hosted modal visual settings are outside this revision.

### Dashboard restructuring following review

The dashboard is a research desk, not a membership or settings landing page. The main content contains a title search over the member catalogue, a link to public search, actual research statistics, recent owned bookmarks, recent owned collections and public publication section links. No plan, access expiry, account-security, sign-out or profile card is displayed in dashboard content. The sidebar contains Dashboard, Research library, Bookmarks and Collections. Profile, Membership & billing and Sign out appear in a compact native disclosure menu in the header, available on authenticated member workspace pages. Sign out remains POST to the existing endpoint with same-origin form protections and the narrowly scoped configured issuer logout CSP; unauthenticated error pages do not receive this additional scope. No client script is introduced. The earlier description of a dashboard membership hero and account card is superseded by this restructuring. No new schema or feature flags; public section links use the validated configured public origin. Browser and staging verification remain outstanding.

## RR-017.1C — independent research pages

Separate GET pages at /account/library (published catalogue, title/type/access filters, save action), /account/bookmarks (owned saved list, title filter, remove action), /account/collections (owned folder grid with published-item counts and creation disclosure) and /account/collections/:id (owned items, add from bookmarks, rename, confirmed deletion). Navigation and dashboard links now point to independent routes, not fragments. Existing POST endpoints remain unchanged; successful add returns to library, remove to bookmarks, collection creation/deletion to collections. Search filters reset after bookmark mutations; existing legacy fragment URLs resolve to the catalogue, not separate sections. All data queries retain active-session/ownership predicates and catalogue published-state conditions. No premium body in metadata views; no schema changes. Browser checks extend to all new pages and collection create/delete. Live visual verification pending.
