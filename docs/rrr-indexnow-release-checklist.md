# RRR-015 — IndexNow release checklist

Preparation only; no network submission or activation authorized by this document.

- Generate an owner-controlled protocol key and publish its exact text at the canonical production host; verify the public HTTPS key response. The protocol key is public, not an account credential.
- Keep staging and previews disabled. Use only https://ruleandratio.in canonical URLs from verified production releases, with explicit handling of removed URLs.
- Derive changed URLs from a reviewed release manifest; validate host and path, deduplicate within and across releases using durable receipts. Do not submit unchanged sitemap inventories.
- Verify deployment provenance, live status, canonical and indexing eligibility before sending changed URLs. For deletions verify the intended removal separately.
- POST to https://api.indexnow.org/indexnow with host, key, keyLocation and urlList (maximum 10,000 URLs per request). Record release SHA, URLs, timestamp and HTTP status. Treat 200 as accepted and 202 as pending key validation; neither proves indexing. Handle 400/403/422 as configuration failures and 429 with bounded backoff. Do not log private data or retry blindly.
- Test with mocked HTTP and preview-disabled fixtures before activation. Obtain separate owner approval for live submissions. No Google indexing benefit is implied.

Reference: https://www.indexnow.org/documentation
