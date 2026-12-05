---
'@benchdog-ts/rum': minor
'@benchdog-ts/core': minor
---

The RUM core sends a page load span. When the navigation entry of the document has a
`traceparent` Server-Timing entry, the span gets that trace and the server span is its parent.
Else the span starts a new trace. The replay records the document request with the trace id and
the span id of the server span, or with `noTrace` (`the server sent no Server-Timing`). The
`request` event type of `@benchdog-ts/core` gets the optional `noTrace` field. An interaction
span gets the code origin of its handler (`code.function.name`, `code.file.path`,
`code.line.number`, `code.column.number`) when the handler starts the first child span. Set
`codeOrigin: false` to turn it off. The RUM core exports `serverTrace`.
