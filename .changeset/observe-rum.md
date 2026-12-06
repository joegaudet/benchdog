---
'@benchdog-ts/rum': minor
'@benchdog-ts/core': minor
---

Add `@benchdog-ts/rum`, the browser core of Benchdog Observe (about 7 kB gzip): page views,
errors with fingerprints and breadcrumbs, web vitals, fetch and XHR spans, interaction spans
named by Harnessed selectors, `traceparent` for the page origin and an allowlist, and `track()`,
with consent and redaction. `createExposureLogger` takes `maxKeys` (default 1000).
