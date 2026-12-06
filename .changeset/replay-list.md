---
'@benchdog-ts/dashboard': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
---

The Replays page lists sessions (Replay Inspector, WI-8): one row for each session with Play,
Person, Entry URL, Start, Duration, Pages, Signals and Device, and a session of more than one
page load opens to show each page load (a Lattice tree grid). The filters are a text search, the
signal chips (All, With errors, Failed requests, Rage clicks, Dead clicks), the time range (24
hours, 7 days, 30 days) and a minimum duration, in the URL; the API filters with the summary
columns. `ReplayList` and `GET /observe/replays` give `sessions`, the sessions of the range.
`<DataGrid>` takes `@subRows` for a tree.
