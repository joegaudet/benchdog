---
'@benchdog-ts/dashboard': minor
'@benchdog-ts/rum': patch
'@benchdog-ts/core': patch
---

The replay page has the inspector (Replay Inspector, WI-6): the tabs Activity, Console, Network,
Errors and Info, with counts, at the side of the player (under it below 64rem). Each list is a
Lattice grid with virtual rows: a row click or Enter seeks the player, the row at the playhead
is marked, the rows after it are grey, and "Follow playback" scrolls the list until the user
scrolls it. Console has level filters and a JSON tree to depth 4. Network has type chips, a
filter with `status:`, `method:` and `domain:`, and the detail tabs Headers, Payload, Response,
Timing and Trace (the backend spans, logs and flag checks of the request). Errors shows the
stack with the source maps of the release and 5 lines of code. Info shows the person, the
session, the browser and OS, the release and the flags with their experiments. `<DataGrid>`
takes `onRowActivate`, `rowTone`, `followIndex` and `onUserScroll`. The replay meta event has
`platformVersion` from the client hints, because the user agent freezes the macOS version.
