---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
---

Add the capture rules of session replay (OBSERVE.md 0.5, sections 5.3, 8.2 and 8.3). The
Observe rules get `capture`: the console levels, the network allow list, the header list and
`bodies`. The core has the pure capture functions (`captureRules`, `networkAllowed`,
`captureHeaders`, `cutText`, `replaySampled`, `replayChunkSummary`, `frustrationSignals` and
`captureErrors`) and the Benchdog replay event types. `PUT /observe/rules` refuses a denied
header, a URL pattern outside the subset and an unknown console level.
