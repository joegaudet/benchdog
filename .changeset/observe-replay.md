---
'@benchdog-ts/core': minor
'@benchdog-ts/rum': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/dashboard': minor
---

Add session replay. `@benchdog-ts/rum/replay` has `startReplay`, which loads rrweb only with
replay consent and a sample hit, masks all text and inputs except the unmask list (Observe spec
section 5), and sends the chunks through the RUM core. The spans and errors of the page carry
`benchdog.replay.id`. The Collector config sends the chunks to `bd_replays` (schema 005, 30
days), and the Observe stores have `replays` and `replayChunks`; a GDPR delete removes the
replays too. The admin API serves `GET /observe/replays` and `GET /observe/replays/:id`. The
dashboard has the replays page and the player, and links an issue event and a trace to its
replay. The privacy form refuses an unmask selector outside the subset (`isUnmaskSelector`).
