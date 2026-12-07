# RR-018.4C.7.4a — Publication controls

The inline release tab now provides advisory readiness, a current private manifest download (same approved review/generation and integrity-checked contract), and contextual next actions. Already verified revisions point to deployment history; earlier verified revisions explicitly warn that the add-only public transfer cannot update an existing article. Existing candidate POST authorization and all local gates remain unchanged. No automatic push, merge, deployment or receipt registration is introduced in this phase.

Dashboard shows a verified publication counter and the list has a separate public delivery filter. Classification uses the existing hash-validated staff-scoped projection, not SQL approximations. Exact scans are limited to 120 accessible matching documents, in batches of 30. Above that cap, dashboard count is unavailable and filtered views request narrower search criteria; ordinary editorial list paging continues unchanged. This is a staging limit, not a scalable materialized index. No private receipt details are included in the filters.

Existing text-only and featured-only workflows are preserved. No migration or additional credentials. Staff Worker rollout after CI. RR-018.4C.7.4b will address the local guided workflow without automatic public transfer or merge.
