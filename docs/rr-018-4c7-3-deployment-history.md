# RR-018.4C.7.3 — Publication and deployment history

The History tab adds a chronological, read-only list of registered inline v2 deployment observations, newest observation first. A receipt records a verified deployment at a point in time, not an independent publication event, an archive snapshot, or continued availability. The latest entry is identified when it matches the latest valid projection; multiple observations may match the same approval. An earlier approval remains historical after reopening or revision changes.

The existing projection's hash and release binding checks are reused. An invalid record displays a generic warning with no link or technical details. The canonical public URL links to the current destination, not historical bytes. Ten records per page, ordered deterministically by observation time, recording time and receipt hash, with numbered page navigation bounded to 9999. New observations appended during browsing can shift page boundaries; numeric navigation avoids exposing private receipt identifiers to non-admin staff.

Owners/admins can inspect release, review, revision, deployment, commit and receipt identifiers. Assigned staff receive only observation status, URL and timestamps. No private receipt or contract JSON is rendered. Existing review, revision and release preparation history remains unchanged.

No new migration, write authority, member catalogue update, or public-content change. Staff Worker rollout after CI; verify History with the actual MSME receipt. Legacy text-only receipt integration and automated publishing remain separate.
