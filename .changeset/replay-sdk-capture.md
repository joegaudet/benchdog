---
'@benchdog-ts/rum': minor
'@benchdog-ts/core': patch
---

The replay entry records the data of the Replay Inspector into the replay chunks, as Benchdog
events (OBSERVE.md section 8.2): the console (with `@rrweb/rrweb-plugin-console-record` 2.3.1,
a new optional peer dependency), a summary of each fetch and XHR request with its trace ids,
the other resources from Resource Timing, the navigations, the Switchyard state changes, the
flag checks, the errors, the rage, dead and error clicks (`SignalDetector`), the visibility of
the tab, and a stop event when the user takes back replay consent. `startReplay` takes
`capture` (the capture rules: headers and bodies only for an allowed URL, never a denied
header), `sampleBy` (`session`, the new default, or `page`) and `signals`. Each chunk has the
summary attributes, the page load number and, on the first chunk, the URL and the user agent.
The RUM core has `listen`, `session`, `pageUrl`, `isCollector`, `replayStop` and the chunk
attributes. The sample is now for each session: a team that wants the old way sets
`sampleBy: 'page'`.
