# RR-CITE v1.0 — authoring and acceptance

Owner-approved house standard, 30 December 2026. Candidate implementation; not release authorization. Indian-law-first journal/book practice with sequential notes, stable authority IDs, accurate pinpoints and optional bibliography. ILI, OSCOLA fifth edition and Bluebook 22nd edition inform the independent house style; no strict external compliance claimed. No new dependency or paid service.

Existing articles default to legacy; B01.02 uses grouped compatibility with citationGroup 1–16. Repeated group numbers are deliberate source memberships, not note occurrences. Do not prefix the title. The B01.02 Markdown body and original review evidence remain unchanged. Grouped narrative citations use terminal numeric bracket forms [1], [1, 5], [2–4], or explicit links to #citation-N. Do not confuse report years with source groups. Grouped mode is compatibility, not scholarly note conformity.

For new scholarly articles set citationStyle: scholarly-v1. Use [^note-id] in narrative text, after punctuation. Do not use Markdown footnote definitions or duplicate occurrences; define notes in metadata. A note can cite multiple authorities. Stable authorityId is per work; use different IDs for different works even with identical titles. Multiple access manifestations of one work use identical bibliographic metadata and authorityId, with different URL/kind/pinpoint. Do not treat a reproduction as authenticated. Full first citation, subsequent short form and (n N) cross-reference are generated from reading order. Explicit chapter namespace is optional; default is slug. Use citationBibliography: true for tables of cases, legislation and secondary bibliography; furtherReading: true marks deliberately uncited works.

Synthetic example (not legal authority):

    citationStyle: scholarly-v1
    citationBibliography: true
    sources:
      - authorityId: example-act
        authorityType: legislation
        title: Synthetic Act, 2020
        url: https://example.invalid/act
        kind: primary
        pinpoint: Section 1
        citationData: { year: 2020, jurisdiction: India, actNumber: '1 of 2020' }
    notes:
      - id: first-note
        uses:
          - authorityId: example-act
            locator: { type: section, value: '1' }

Authority types: judgment, legislation, instrument, book, chapter, journal, report, web, newspaper, treaty, foreign, dataset, other. Metadata fields and required combinations are in citation-core.mjs. Dates use ISO YYYY-MM-DD, rendered day month year; access date must be actual. Locators: paragraph(s), section(s), article(s), page(s), clause(s), rule(s), heading, table; whole requires a reason when no precise locator is available. Use optional reviewed qualifier and signals See, See also, Cf., But see. Never invent a source date, identifier, locator or reviewer. Foreign/other explicit fullCitation requires jurisdiction and identifier. Format rules are deliberately modular; exact specialist conventions remain human-reviewed.

Digital: native semantic superscripts, linked numbered endnotes and back links; optional unnumbered authority tables/bibliography. Print stylesheet supports readable A4 endnotes and full scholarly source URLs; true page-footnotes, book pagination and PDF/book export remain separate future work. No site-specific deployment or external indexing is part of authoring.

Validation: npm run test:editorial and npm run test:publishing (RR_TEST_BROWSER=1 for Chromium). Check exact source integrity, marker semantics, print proof, accessibility and review record staleness. Structural validation does not certify legal accuracy. Local editor preview uses the shared renderer; invalid citation data blocks review readiness and shows an error. Historical hash-bound reviews are never transferred. Candidate must undergo separate CI, owner technical acceptance and authorized release.

## RRR-CIT-002 — Consolidated grouped references

The optional citationGroups definitions activate the consolidated grouped compatibility presentation (Notes and References). Each number maps in order to unique stable sourceIds on the existing source array; all existing title, url, kind, pinpoint and citationGroup values remain canonical and review identities stay unchanged. Optional citationDetails supports paired caseName/caseLabel (the latter must match the original title prefix), reportedCitations and verified ISO decisionDate. Group qualifier preserves cross-source evidence, not a copied second reference list. Source details and group qualifications are rendered in one section, including print; preserve #sources, #citation-N and the historical #sources-and-authorities alias. The migrated B01.02 narrative prefix, original source records and historical approvals remain exact; its separately archived original terminal reference block was reconciled before removal. The three legacy articles remain unchanged. For new scholarly-v1 and consolidated grouped articles, explicit manual reference-list headings are rejected, not silently stripped; author notes/authorities in metadata. Scholarly notes and optional derived authority tables remain supported. New raw hashes require explicit exact-diff review; no historical review hash is transferred. No automatic source classification change, new legal research, pagination-capable book export or external style certification.

## RRR-FMT-001 — Article typography

Owner-approved journal/book-style paragraph alignment (31 December 2026; isolated candidate, not release authority). The single shared `src/styles/article-typography.css` module targets direct narrative paragraphs within the explicit `rr-article-prose` wrapper on public ArticleLayout and both local editorial preview modes. Paragraphs are justified at every screen width, including mobile, with a left-aligned final line. The owner’s 31 December 2026 correction supersedes the previously proposed narrow-screen alignment exception. Print retains justification regardless of screen width. Check narrow-screen word spacing and overflow without silently reverting to left alignment. No changes to article text, dates, citation metadata, reference layouts, lists, tables, headings, quotations, captions, page dimensions or historical review hashes. Non-article statutory proof and UI paragraphs are outside the scope. The editorial proof remains an approximation of website geometry, not a full typesetting or WCAG certification. Existing browser regression suite runs four real articles at seven viewport widths, narrow-viewport print computed alignment, and actual disposable loopback editorial proof/edit/refresh/print checks. Existing citation, publishing, security and discovery regressions remain intact. Retained visual and A4 proof review is required at separate technical acceptance; no new dependency or paid service.
