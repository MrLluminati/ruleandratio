# Publication verification through Cloudflare Access

This is the transport phase only. It does not populate the member catalogue,
change publication eligibility, or grant any database or staff permissions.

## Access setup

Create a dedicated short-lived Access service token (RR - Publication Verifier).
Use a Service Auth policy matching only that token. Do not use Bypass, Everyone,
or add the machine policy to an application which also protects member or staff
origins. Keep the existing human email Allow policies.

The verifier requests the canonical site (ruleandratio.in) and the exact immutable
production deployment selected by the Pages API (a hexadecimal subdomain of
ruleandratio.pages.dev). Before attaching the service policy, separate the
canonical hostname from the mixed Private Development application, or configure
a dedicated, appropriately scoped Access application. Keep the member/public
staging and editorial applications human-only. Preserve the Pages wildcard
human protection; scope machine access to the current immutable production
hostname where supported, updating it when the canonical deployment changes.
If using the existing Pages wildcard for machine access, the token can also
read historical and preview deployments; that wider scope requires an explicit
decision. Do not remove existing protection while moving destinations. Retest
anonymous and authorized browser access after any Access changes.

## Local credentials

The existing RR_PAGES_READ_TOKEN is still required for the Pages API metadata
lookup. It is distinct from the Access client ID and secret. Set both
RR_ACCESS_CLIENT_ID and RR_ACCESS_CLIENT_SECRET in the local process environment
from secure storage. Do not commit them, paste them into chat, include them in
command history, or place them in a public workflow. Unset both after use.
Leaving both absent preserves the future public-site verification mode.
Setting only one, or either to an empty value, fails closed.

Run the existing read-only check:
```powershell
node scripts/public-release-provenance.mjs --check-site ruleandratio
```

A successful check still requires the exact canonical deployment and matching
homepage/provenance bytes and hashes. The same transport is used by standard
and inline-media release handoff, including WebP requests; image checks are
unchanged. Requests are HTTPS GETs with redirect following disabled. Access
headers are restricted to the canonical and hexadecimal deployment hosts and
never sent to the Pages API, staff/member Workers, or third-party origins.

## Acceptance

- Test without credentials: protected publication endpoints fail closed.
- Test with the dedicated token: homepage provenance check passes.
- Verify the token cannot access member or staff origins (no application data
  returned), and anonymous browser requests remain protected.
- Confirm existing authorized human browser access still works.
- Remove or rotate the token on expiry or suspected disclosure.
- Do not run catalogue --apply until inline receipt support is implemented and
  its checks pass. Existing premium records must remain intact.

No changes to Cloudflare, databases, or deployment state are made by this phase.
