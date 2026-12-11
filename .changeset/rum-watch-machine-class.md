---
'@benchdog-ts/rum': patch
---

`rum.watchMachine` now accepts a Switchyard `Machine`, and not only an interpreter. A `Machine` has
no `configuration` field, so the call threw. The configuration now comes from `snapshot()`.
