# Phase D.4 — Receipt-to-catalogue handoff

The three trusted operator-side release tools now support the optional suffix
`--record --sync-catalogue` when verifying a deployment. It explicitly
authorizes the existing verified member catalogue insertion after the staff
receipt has been successfully registered and acknowledged. No network API,
public CI credentials, background task or Worker binding is introduced.

## Invocation

Use the existing approved release inputs and a fresh private receipt path.
The three forms are:

```sh
node scripts/public-release-provenance.mjs <manifest> <candidate> <PR-number> ruleandratio <private-receipt.json> --record --sync-catalogue
npm run media:handoff -- <manifest> <package> --verify-deployment <package-sha256> <PR-number> ruleandratio <private-receipt.json> --record --sync-catalogue
npm run media:inline-handoff -- <manifest> <package> --verify-deployment <package-sha256> <PR-number> ruleandratio <private-receipt.json> --record --sync-catalogue
```

For the inline tool, the existing historical CI evidence option (when needed)
must precede the final two flags. It is not a receipt import. Existing
credential, approval, canonical deployment, Git artifact, media and CI
requirements remain unchanged. `--record` alone still records only the
receipt; no flags still means observation only. The new flag without
`--record`, or reordered/duplicate flags, is rejected.

## Outcomes

The staff ledger must return the exact expected receipt digest. The catalogue
engine independently rereads the newest registered staff receipt and rejects a
different hash, reconstructs the current approved release, verifies both live
production origins and rechecks approval and deployment. Existing guarded
metadata-only insertion and exact readback remain mandatory.

- Exit 0: registration and requested handoff confirmed (inserted,
  already-synced or reconciled); or legacy observation/record-only completion.
- Exit 1: verification/registration not confirmed; no automatic handoff.
  A receipt registration response can fail after commit; inspect the staff
  ledger before retrying.
- Exit 2: staff receipt acknowledged, catalogue handoff not confirmed. Do not
  repeat the publication, merge or receipt registration. A member insert may
  already have committed. Run the printed read-only recovery command.

```sh
node scripts/public-member-catalogue-sync.mjs <release-id> --check
```

If already synced, no further action is needed. If eligible for insertion,
review and explicitly run the same command with --apply. If verification fails
or a conflict is reported, resolve that failure before any write. Manual
recovery uses the newest valid registered receipt; it does not accept a local
receipt file. Do not roll back or delete the staff receipt.

There is no automatic write replay, no cross-database transaction, no
publication status change, no premium-body or entitlement write, and no
bookmark/collection modification. No new migration or Worker redeployment is
required. Durable queue state, restart recovery, Studio status UI, and
unattended execution remain later phases. Existing live featured-only
acceptance remains outstanding.

## Regression tests

```sh
node --test scripts/test-public-member-catalogue-sync.mjs scripts/test-public-release-provenance.mjs scripts/test-public-release-bridge.mjs scripts/test-media-handoff.mjs scripts/test-inline-media-handoff.mjs
```

The new tests verify opt-in flag parsing, receipt acknowledgment ordering,
record-only compatibility, all successful catalogue outcomes, rejection of
failed/ambiguous receipt registration, and no replay after catalogue failure.
These tests use local fixtures and mocks, not live credentials.
