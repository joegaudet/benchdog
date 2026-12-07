---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
---

Find telemetry by code. Schema 007 adds the columns `CodeFile`, `CodeLine` and `CodeFunction` to
spans and log records, with a skip index on the file. An exception record with no `code.*`
attributes gets the first in-app frame of `benchdog.frames`. The Observe stores have
`codeFiles`, `codeLines` and `traceFacets`, and the log search takes `spanId`, `codeFile` and
`codeLine`. The admin API serves `GET /observe/code`. `GET /observe/traces/:id` adds the code
metadata of each release, `codeHosts` and `truncated` (more than 20,000 spans), and maps the code
origin of browser spans with the source maps. Each event of `GET /observe/issues/:fingerprint`
adds `frames`, `releaseCode` and `causes` (the exceptions of other services in the same trace).
The core has `readFrames` and `recordCode`. Run `pnpm --filter @benchdog-ts/observe load:code`
for the load test of the Code page.
