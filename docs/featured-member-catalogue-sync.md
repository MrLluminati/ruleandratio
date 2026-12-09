# Featured-only publication → member catalogue (Phase D.3b)

Featured-only releases use their existing reviewed private preparation contract
`rr.media-preparation.v1` and exact three-file package (article, featured WebP,
thumbnail WebP). Standard and inline release schemas keep their separate paths.
A local v1 receipt is not authority to add a catalogue record.

## Prerequisites

- Apply staff-only migration `0023_featured_deployment_receipts.sql` through
  the controlled staff staging migration process before using the updated
  inventory or registering a featured release. Do not apply it to member D1.
- Use a trusted checkout, pinned staging configurations and authorized GitHub
  and Wrangler sessions. Keep RR_PAGES_READ_TOKEN, paired RR_ACCESS_CLIENT_ID /
  RR_ACCESS_CLIENT_SECRET and the separate RR_D1_WRITE_TOKEN in secure local
  storage. The last credential is needed only for receipt registration.
- The current canonical production deployment must have its exact immutable
  hostname permitted by the dedicated Access application. Preserve anonymous
  protection and the human-only staff/member/staging policies.
- An explicitly public-approved featured-only article must have its original
  private media, exact reviewed metadata version, deterministic package and
  confirmed package hash. The release PR must be merged on main with the exact
  three reviewed additions and successful exact-head Build and Cloudflare
  checks. Missing or ambiguous CI evidence blocks registration.

## Controlled receipt registration

The existing featured-only release handoff accepts an optional explicit
`--record` only during deployment verification:

```sh
npm run media:handoff -- <private-manifest.json> <private-package-directory> --verify-deployment <confirmed-package-sha256> <merged-pr-number> ruleandratio <new-private-receipt.json> --record
```

The receipt path must be outside the repository and must not already exist.
The CLI revalidates approval, reconstructs and checks the package, verifies
merged PR identity, both required Build jobs and exact-head Pages checks,
and verifies current canonical production ancestry and all exact artifact
blobs. A later canonical descendant is acceptable only if it retains the exact
approved files. The article and both WebPs are verified at both production
origins. The final approval, deployment, PR and CI checks precede a conditional
parameterized staff D1 insert. The insert checks the exact current review,
active authorized actors, release identity, registered image bytes metadata
and reviewed metadata version. The staff ledger is append-only; duplicate or
replacement attempts fail closed.

The normal verify-deployment invocation without --record retains its existing
read-only v1 observation behavior. No local receipt import is provided. If an
insert response is ambiguous, inspect the staff ledger before retrying. A
receipt does not change editorial publication status or member permissions.

## Member catalogue

```sh
node scripts/public-member-catalogue-sync.mjs --inventory
node scripts/public-member-catalogue-sync.mjs <release-id> --check
# Only after a successful check and explicit operator approval:
node scripts/public-member-catalogue-sync.mjs <release-id> --apply
node scripts/public-member-catalogue-sync.mjs <release-id> --check
```

The inventory includes standard, inline and featured staff receipt counts.
The sync loads the newest registered featured receipt (no fallback or local
receipt input), rebuilds the package from current approved content and the
registered original, verifies exact package/receipt binding and public image
references, checks the merge, observed deployment and current canonical Git
trees, and verifies both WebPs and article at both production origins. It
rechecks approval, receipt identity and current canonical deployment before
the existing guarded metadata-only member insertion. Uncertain member writes
are reconciled by exact guarded readback, without automatic replay.

No article body, premium content, entitlement, bookmark or collection is
written by catalogue synchronisation. No member migration or Worker deployment
is needed. Cross-database atomicity, unattended execution, updates and
withdrawals remain outside this increment.

## Tests

```sh
node --test scripts/test-public-member-catalogue-sync.mjs scripts/test-media-handoff.mjs scripts/test-media-release-package.mjs scripts/test-inline-media-handoff.mjs scripts/test-public-release-bridge.mjs
```

These synthetic regression tests do not require production credentials. They
exercise real regenerated WebPs, receipt schema and hash binding, both-origin
media checks, the guarded SQL and append-only ledger, and existing release
and catalogue protections. Full CI and live acceptance are separate. Do not
publish synthetic test articles to exercise live acceptance.
