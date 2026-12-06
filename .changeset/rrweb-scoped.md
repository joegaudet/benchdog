---
'@benchdog-ts/rum': minor
'@benchdog-ts/dashboard': patch
---

Move from the deprecated `rrweb` package to `@rrweb/record` 2.3.1 (the peer dependency of
`@benchdog-ts/rum/replay`) and `@rrweb/replay` 2.3.1 (the dashboard player). Install
`@rrweb/record` in place of `rrweb`. The masks and the events do not change.
