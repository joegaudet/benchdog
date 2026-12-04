---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
---

Add the replay summary, metadata and errors. Schema 006 adds the summary columns of
`bd_replays` (session, page load, entry URL, user agent, release and the counts of section 8.2),
as `MATERIALIZED` columns, so an older chunk has 0 and empty values. `ObserveStore.replays` now
takes a `ReplayQuery` (`q`, `signals`, `minDurationMs`) and gives `{ replays, total }`, and the
stores have `replayMeta` and `replayErrors`. `GET /observe/replays` takes `days`, `q`, `signal`
and `minDurationMs`, and gives `total` and `matched`. `GET /observe/replays/:id` gives `meta`,
`missing` and `truncated` (20 MB). `GET /observe/replays/:id/errors` gives the errors of a replay
with the source-mapped frames and 5 lines of code from `sourcesContent`. The core has
`userAgentInfo` and `deviceName`.
