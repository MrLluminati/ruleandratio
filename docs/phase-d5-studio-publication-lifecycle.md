# Phase D.5 — Studio publication lifecycle

## Scope

Studio reads the existing standard, featured-only and inline staff deployment
receipt ledgers. The existing assignment-scoped document access rules, bounded
list classification, history pagination and receipt/contract hash verification
remain in force. A verified observation is historical; it is not a fresh
availability check or a member catalogue confirmation.

The release tab now distinguishes legal approval, private preparation, production
deployment, staff receipt registration and member catalogue status. Owners and
administrators alone see the preparation controls, manifest links, technical
evidence and read-only operator recovery guidance. A current public-approved
review, active reviewer and compatible reserved identity are required for the
public preparation form. Synthetic content is excluded. Premium preparation
remains separate. Existing candidate/contract and staging-publication route
authorization and server-side release checks are unchanged.

Current verified observations suppress duplicate preparation prompts; earlier
observations require a separate controlled update workflow. A new standard
release requires the original candidate artifact as well as the bound manifest.

## Security and limitations

No new Worker bindings, credentials, production publishing endpoint, database
migration, member database access or catalogue mutation is introduced. The
existing staff receipt is not proof that the member catalogue has been written.
Studio therefore explicitly displays "Not independently confirmed" and, for a
current verified release, provides the owner/administrator with the existing
read-only catalogue verification command. Review the check outcome before any
separately authorized apply. Never repeat a publication, merge or receipt
registration to recover an uncertain catalogue handoff. Do not infer failure
from missing evidence. Durable runner acknowledgements and automatic status
reconciliation remain Phase D.6 work.

## Acceptance

- Run the full Studio and editorial test suites and publishing/browser CI.
- Verify standard, featured-only and inline synthetic receipt fixtures, malformed
  bindings, stale approvals, private technical evidence and scoped staff access.
- After merge, deploy the existing staff Worker with its existing configuration
  and verify the approved MSME document's release and history tabs. Check an
  unverified document and role restrictions where authorized accounts exist.
- Check the existing catalogue read-only; do not register another receipt merely
  to test the screen. No new D1 migrations or member Worker deployment are needed
  provided staff migrations 0015_public_deployment_receipts, 0021 and 0023 are
  already applied.
- Genuine new-release end-to-end acceptance and Access isolation regression
  checks remain outstanding from D.4 and belong to the overall release gate.
