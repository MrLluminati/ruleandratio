# Member catalogue automation — Phase D.3 first increment

This increment keeps the existing operator-driven, verified production workflow.
It does not enable unattended execution, change the Access applications, publish
an article, or create a new database migration.

## Credential boundary

The shared public release bridge strips RR_PAGES_READ_TOKEN,
RR_ACCESS_CLIENT_ID, RR_ACCESS_CLIENT_SECRET and RR_D1_WRITE_TOKEN
(case-insensitive) from every child environment constructed by its run helper,
including explicitly supplied environments. The parent retains the credentials
for its scoped API/HTTPS requests. Existing GitHub/Cloudflare CLI authentication
is still needed separately. This is not OS isolation, a complete environment
allowlist, or protection from an untrusted local process. Do not run release
scripts from untrusted branches or with unreviewed dependencies. Do not store
private verification credentials in public CI.

Explicit Cloudflare account IDs in the staff/member D1 configs must match the
existing pinned staging account; omitted account IDs continue to use the
existing Wrangler session and pinned database identifiers.

## Trusted local entry point

The sync script exposes synchronisePublicCatalogue(root, releaseId, mode)
for later trusted operator orchestration. It always verifies the repository
origin, stored current approval, registered deployment receipt, Git artifacts,
canonical live deployment and its immutable counterpart. Inline media are
regenerated and verified at both origins. The supported release schemas remain
standard public releases and registered inline releases; other schemas fail
closed. No caller-supplied receipt or evidence is accepted.

The existing CLI modes and output are retained. The internal completion result
distinguishes eligible (read-only), already-synced, inserted and reconciled.
The final approval/deployment check precedes insertion. A failed or ambiguous
insert triggers an exact guarded catalogue readback, not a second insert. If the
readback confirms the same managed public identity and artifact, the result is
reconciled (not a claim that this attempt performed the write). Otherwise stop
and inspect the ledger; no automatic replay. A successful insert also requires
readback. If that readback fails, inspect before retrying.

The remaining cross-database race is not removed: this is point-in-time
verification and cannot atomically commit against the staff database and the
member database together. Future queue/runner work must explicitly handle
approval invalidation, competing jobs, durable job state and reconciliation.

## Acceptance

Run from a trusted checkout:
```sh
node --test scripts/test-public-release-bridge.mjs scripts/test-public-member-catalogue-sync.mjs
```
Full CI remains required. Before live read-only acceptance, verify the current
canonical deployment's exact dedicated Access hostname and both origin proofs.
Then run the existing catalogue check and inventory. No live write, migration,
or Worker deployment is needed for this increment.

Featured-only preparation, dynamic staging publication, withdrawal and updates
remain outside this increment. No production launch permission is implied.
