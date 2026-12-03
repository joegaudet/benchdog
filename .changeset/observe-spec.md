---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
---

Add the Observe rules of `spec/OBSERVE.md` 0.1 to the core: `validateEvent`, `shouldExpose`,
`consentDecision`, `redact`, `replayMasked`, `fingerprintText` and `fingerprint`. The client
payload has an optional `rules` field. `createAdminApi` takes `observeRules` and serves them in
`GET /client`.
