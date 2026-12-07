# RR-018.4C.7.4b — Guided local inline publication

Run `npm run media:publish` in an interactive terminal inside the Rule & Ratio repository (on Windows, `npm.cmd run media:publish`). Keep the Studio private inline preparation manifest outside the Git repository, for example in Downloads. Enter its path when requested; pasted quoted paths and spaces are supported.

The guide performs **one stage per invocation**, with no stored workflow state or assumed authorization. It identifies the private package directory for the release, prompts if more than one matches, regenerates and verifies exact package bytes, and displays the full package hash and artifact inventory.

1. Create a private package, inspect its article and images, then type PREPARE LOCAL to run the existing local rehearsal/branch preparation. Cancelling leaves the private package available.
2. Resume an existing private package and prepare a local release branch. The original create-only branch guard still applies.
3. Explicitly type AUTHORIZE PUBLIC PUSH after reviewing the exact verified package. The original handoff script checks current approval, exact branch and base before public disclosure; it creates a draft PR and does not merge.
4. After separately making the PR ready and obtaining required CI, enter its exact number for the existing pre-merge check. Squash merge remains a separate administrator decision.
5. After merge, choose VERIFY (read-only production observation plus private receipt file) or VERIFY AND RECORD (fresh verification and staff ledger registration). The Pages project is pinned to ruleandratio; the guide suggests a new receipt filename outside the repo. Historical CI identifiers are optional and must come from previously verified evidence, not guesses.

No shell interpolation, no public push without explicit typed confirmation, no automatic merge, no import of historical receipts, no new database migration, no new release authorization. The existing package/rehearsal/handoff/registration modules retain enforcement. Any failed stage stops the guide; the original standalone commands remain available for troubleshooting. Public transfer may already have occurred if a later check fails. Never repeat a transfer blindly.

Existing Cloudflare and GitHub CLI authentication is required. Verification uses RR_PAGES_READ_TOKEN, and registration additionally requires RR_D1_WRITE_TOKEN. These values are not requested by the guide, written to disk or printed; they are removed from the guide's environment and forwarded only to the appropriate verification child. The existing registration script removes the D1 write credential from its child process environment. Credential retrieval and further token isolation are separate milestone 7.4c. This utility supports first-time inline public releases only; text-only, featured-only, premium and replacement publishing are not expanded.

CI covers stage sequencing, explicit confirmation, cancellation, failure propagation, argument construction, credential routing and private manifest path validation without public side effects. Live acceptance must use a real newly approved release, not overwrite the existing MSME article or publish synthetic fixtures.
