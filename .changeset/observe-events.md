---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/cli': minor
'@benchdog-ts/dashboard': minor
---

Add typed events (Observe spec 0.2). The core has `eventRecord` (OBSERVE.md section 8),
`createTracker` with `track()`, `otlpHttpSender`, `checkPattern`, and the Observe config store
(`MemoryObserveConfigStore`). `createAdminApi` takes `observeConfig` and serves
`GET /observe/config`, `GET /observe/config/audit`, `PUT /observe/rules`,
`PUT /observe/events-schema` and `GET /observe/events/rejects`. `GET /client` serves the stored
rules. The Collector config checks events against the events file and sends the rejects to
`bd_event_rejects`. `ClickHouseObserveConfigStore` keeps the config in ClickHouse. The CLI has
`benchdog events codegen` (TypeScript, Ruby and Python) and `collector-config --config`. The
dashboard has an Events page, the events file form and the Privacy form for the redaction rules.
The admin API validators now load their run-time helpers in the same way in Node and in bundlers.
