---
'@benchdog-ts/observe': minor
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/cli': minor
---

Add the Observe ingest base. `@benchdog-ts/observe` is new: the ClickHouse schema (`otel_*` and
`bd_events`), `ClickHouseObserveStore`, `MemoryObserveStore`, `migrate()` with retention, and the
OTel Collector config compiler (`collectorConfig`, `collectorYaml`). The core has the
`ObserveStore` types and exports `DETECTORS`. `createAdminApi` takes `observe` and serves
`GET /observe/events`, `GET /observe/traces/{traceId}` and `GET /observe/logs`, and
`GET /capabilities` has `observe`. The CLI has `benchdog collector-config`.
