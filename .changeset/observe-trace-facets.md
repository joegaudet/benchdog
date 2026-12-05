---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
---

Add the data of the traces list (FR-10 of the code links PRD). `TraceQuery` takes `release`
(the traces with a span of that `service.version`) and `maxDurationNs` (the traces of that
duration or shorter). `searchTraces` and `traceFacets` of the memory and ClickHouse stores use
both filters. Each `TraceSummary` adds `serviceCount` and `services`: for each service, the sum
of the durations of its spans in ms. `GET /observe/traces` takes `release` and `maxDurationMs`,
and adds `facets`, the facets of the same search with no limit, to its response.
