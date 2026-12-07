# RR-018.4C.7.4b — Portal publishing: public catalogue foundation

Owner requirement (7 December 2026): routine writing, review, publishing, updating and withdrawal must happen in Studio, without PowerShell, GitHub PRs, manifests or manually handled tokens. PR #69 is superseded. Legacy deployment receipts remain historical evidence, not current authority to publish.

## Isolation and data model

Use a new, separate public-content D1 database. Its migration folder is publishing/migrations, not studio/migrations. Only public-ready snapshots, stable public routes, and minimal operational metadata belong there. Staff D1 remains authoritative for private drafts, review evidence, assignments, credentials and media originals. Member D1 and premium delivery remain unchanged. Public reader must not have a staff/member database binding. Future publisher service must authorize exact current public approval, validate public-only output, atomically expose an active revision, handle failures idempotently, and reconcile private audit events. Cross-database operations cannot be assumed atomic.

The foundation adds globally reserved slugs, deterministic public paths and legacy static reservations; immutable public snapshots; one active published revision per route; a generation counter for conditional activation, first publication timestamp preservation, and withdrawal without deleting history. Legacy reservations cannot be taken over by normal updates. SQL constraints are defense in depth; only the future trusted publication service may write this DB. The reader queries only the active published revision, checks digest, shape and route binding and fails closed on corruption. No HTTP endpoint or database binding is enabled. Text-only public snapshot schema v1 does not accept HTML, image tokens, private media metadata or review notes. Reviewed prose itself must still be checked by the future publisher; shape checks alone cannot detect confidential prose.

## Cutover plan

- 7.4b: catalogue contract and isolated schema (this PR).
- 7.4c: staged dynamic public article renderer, route inventory and collision tests; retain existing static site and public URLs. Inventory must include all static publications/drafts and reserved routes before portal publication is enabled. Decide public Worker routing only after validating the Astro/static compatibility and current Cloudflare configuration.
- 7.4d: server-side public media derivatives, separate R2 storage, safe MIME, immutable paths, byte integrity, cost protection and failure cleanup. Extend snapshot contract with reviewed media.
- 7.4e: portal publishing service and authorization, current-review recheck, idempotent activation, public verification, audit and Studio button. No GitHub publication step.
- 7.4f: updates, withdrawal, rollback with appropriate approval and cache invalidation.
- 7.4g: scheduling with server-side authorization and revalidation.
- 7.4h: integrate lists, search, SEO metadata, sitemap, RSS and structured data.
- 7.4i: migration of existing live content and end-to-end acceptance, preserve canonical URLs, existing media and historical receipts; switch routes only after staged verification, with rollback plan.

One-time infrastructure creation/deployment remains a development operation. This PR deliberately does not create cloud resources, invent database IDs, apply migrations, change DNS/routes, enable an endpoint or migrate the MSME article. Actual public and staff environments will be bound in later stages, never apply this schema to the existing staff/member DB. Text-only foundation is not a publishable portal feature yet. Static article replacement and premium delivery are not enabled. Public record retention is not a legal deletion mechanism; later controlled erasure and cache policy need explicit design.
