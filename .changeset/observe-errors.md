---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/cli': minor
'@benchdog-ts/dashboard': minor
---

Add errors. The Observe stores group the error records into issues by `benchdog.fingerprint`
(`issues`, `issueEvents`) and keep the source maps of each release (`SourceMapStore`). The
Observe config keeps the state of each issue (open, resolved in a release, ignored), and
`issueState` says when a resolved issue regresses. The admin API serves `GET /observe/issues`,
`GET /observe/issues/:fingerprint` (the events, with the source maps applied to the stack),
`PUT /observe/issues/:fingerprint`, `GET /observe/releases` and
`PUT /observe/releases/:release/sourcemaps`. The CLI has `benchdog sourcemaps upload`. The
dashboard has the issue list, the issue page (stack, breadcrumbs, trace and logs of each event)
and the releases page with the source map form.
