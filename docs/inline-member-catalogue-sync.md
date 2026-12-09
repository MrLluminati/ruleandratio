# Inline publication → member catalogue (Phase C)

The operator CLI now accepts the existing single-file release contract or an approved
`rr.inline-media-preparation.v1` contract backed by a registered
`rr.inline-media-deployment-receipt.v2` observation. It does not publish an article,
import a local receipt, or change the Studio workflow. The existing member-side
append-only sync ledger and atomic insert trigger are reused; no migration is
required if migrations 0016 (member) and 0021 (staff) are already applied.

## Prerequisites

- Pinned local staging Wrangler configurations and an authorised Wrangler session
  for staff D1/R2 reads and member D1 access. Install locked dependencies.
- Correct repository origin; approved revision, reviewer and requesting admin
  must still be active and the stored review evidence and image metadata must match.
- The registered inline receipt must be present in staff D1.
- Local `RR_PAGES_READ_TOKEN`, and (while the site remains Access-protected)
  paired `RR_ACCESS_CLIENT_ID` / `RR_ACCESS_CLIENT_SECRET`. Keep secrets local.
  Never use the broader D1-write API token as the Pages API token.
- The exact canonical deployment hostname must be permitted by the dedicated
  service-token Access application. Do not broaden to a wildcard or disable Access.

## Controlled operation

From the repository root:

```sh
node scripts/public-member-catalogue-sync.mjs --inventory
node scripts/public-member-catalogue-sync.mjs <release-id> --check
```

Inventory reports single-file and inline staff receipt counts separately.
The check is read-only against live databases and publication endpoints (local
Git fetch and temporary original-image downloads are needed for verification).
For inline releases the command regenerates the exact private package from the
current approved revision and registered original media. It compares the package
and artifact inventory to the newest registered receipt, verifies the regular
Git blobs in the release merge, recorded deployment and current canonical
production trees, and checks their ancestry on main. It verifies current
production HTML and provenance and every approved WebP response at both
canonical and immutable origins, using the existing scoped transport and image
integrity/cache checks. It then rechecks staff approval, receipt identity and
canonical deployment. If any check fails, stop and investigate; do not bypass
a guard, fall back to an older receipt or manually insert a catalogue row.

Only after successful read-only acceptance and an explicit operator decision:

```sh
node scripts/public-member-catalogue-sync.mjs <release-id> --apply
node scripts/public-member-catalogue-sync.mjs <release-id> --check
node scripts/public-member-catalogue-sync.mjs --inventory
```

Apply repeats verification before the same atomic, metadata-only insertion used
by single-file releases. An exact managed, published public record is a no-op;
different artifacts, conflicting identities, unmanaged/withdrawn rows or premium
content are rejected. No premium body, entitlement, bookmark, collection,
staff receipt, private media or publication is written. Verify the article
appears in the member research library, links to the canonical article and can
be bookmarked and added to a collection by an authorised test member.

## Boundaries

This is an operator-side point-in-time verification, not automatic Studio
integration or a cross-database transaction. Keep the approved revision,
deployment and catalogue stable during the check/apply window; staff D1 and
member D1 are distinct databases and cannot share a transaction. If an insertion
is reported as failed after submission, inspect the ledger before retrying.
Regeneration requires the same pinned media toolchain and the registered originals;
an unavailable or changed original, mismatched derivative or unavailable live
deployment fails closed. Changes to an already-synced artifact or withdrawal
require a separate reviewed lifecycle workflow. No production public-launch
clearance is implied.
