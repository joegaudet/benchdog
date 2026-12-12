---
'@benchdog-ts/core': minor
'@benchdog-ts/rum': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

OBSERVE.md 0.7: the RUM SDK adds `user_agent.name` and `user_agent.version` (the browser name and
major version, from the new `browserAttributes`) to each error record. It sends no raw user agent.
`ObserveStore` gets `issueBrowsers`: a host with its own store must add it.
`GET /observe/issues/:fingerprint` gives `browsers` on the issue (the 10 browsers with the most
records) and `browser` on each event. The issue page shows a Browser column and the browser
shares. A record from before 0.7 shows —.
