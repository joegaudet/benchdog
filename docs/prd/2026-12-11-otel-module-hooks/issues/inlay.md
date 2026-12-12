# inlay: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Inlay maps each kind of co-edited document (board, outline, code, sheet, whiteboard, slides, poll, form, map) onto records in a Dovetail shared map, with presence on the Dovetail awareness; it runs in the browser and owns no transport. The writes are single choke points (Records.put/patch/move/remove), but they run once per pointer move or keystroke and carry document content, so hooks belong on the coarse edges (open a document, sheet apply/undo, capability error, remote merge counts), not on each write.

## Telemetry today

none. No OpenTelemetry, no Benchdog binding, no performance marks. The only reporting is an optional onError of sheetCollab that defaults to console.error (packages/lattice/src/sheet.ts:906) and the onError of the demo relay (relay/src/relay.ts:99).

## Scores (13 of 21)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 2 | Each write is one method (put, patch, move, remove; openDoc; sheet apply and undo; poll vote), but a user gesture such as a drag is many writes with no method that starts and ends it. |
| seams | 2 | Records.onChange gives the changed ids and the origin (local or merged), SplineSync.subscribe gives remote changes and sheetCollab takes onError, so counts and errors are reachable today; nothing public gives a duration or the open of a document. |
| propagation | not applicable | Inlay owns no process boundary: core only reads and writes a RecordMap, and the WebSocket belongs to Dovetail. A merged change arrives with an origin and no trace context, which is a Dovetail question; the relay in the repo is a demo deployment of the Dovetail server. |
| conventions | 2 | No semantic convention fits a CRDT document, but the fixed list of kinds and the named error classes give stable custom names (inlay.doc.open with inlay.kind). |
| naming | 3 | Each component has data-test-inlay-* attributes, a data-state and a harness; the kinds are a fixed list. |
| privacy | 1 | A record is the document content itself and presence holds the id and name of each person. Risky fields: every record field except id, rank and parent; form answers; sheet cell values in SheetWireOp; code text; poll question, options and voter ids; PeerUser.id and name. Only kind, operation type and counts are safe. |
| cost | 1 | A drag makes one write and one awareness frame per pointer move and the view presence writes up to 10 times a second, so a call per write matters; core also has no runtime dependency today, so even @opentelemetry/api is a new one. |
| parity | not applicable | TypeScript only. |
| testability | 2 | Records takes any RecordMap (an in-memory map exists in core), sheetCollab takes a clock, and each component has a harness; there is no tracer to inject yet, so a test would register a global in-memory provider. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `inlay.doc.open` | span | `packages/core/src/kinds.ts:141` | `inlay.kind`, `inlay.kind.version`, `inlay.doc.created` | none (do not record the room or document name) |
| `inlay.capability.error` | event | `packages/core/src/kinds.ts:89` | `inlay.kind`, `error.type` | none |
| `inlay.sheet.apply` | span | `packages/lattice/src/sheet.ts:1050` | `inlay.sheet.op.count`, `inlay.sheet.op.types`, `inlay.sheet.applied.count` | SheetWireOp carries cell values and formulas: record the op types and counts only |
| `inlay.sheet.undo` | span | `packages/lattice/src/sheet.ts:1059` | `inlay.sheet.op.count`, `inlay.sheet.direction` | none |
| `inlay.sheet.error` | event | `packages/lattice/src/sheet.ts:906` | `error.type` | the error message can name a cell or a value |
| `inlay.remote.merge` | breadcrumb | `packages/core/src/records.ts:121` | `inlay.kind`, `inlay.change.count` | record ids only as a count; coalesce to at most one each second |
| `inlay.poll.vote` | event | `packages/core/src/poll.ts:79` | `inlay.poll.closed` | user id and option id |

## Gaps

- **No boundary for a user gesture** (owner: module, size M). A drag or a typed word is many map.set calls. A span needs one start and one end for each gesture, for example a transaction helper in core or a hook at the component level.
- **A merged change has no trace context** (owner: module, size L). Records.onChange gets only ids and an origin, so a remote merge cannot link to the trace of the peer that wrote it. The update frame belongs to Dovetail, so the fix is there, not in Inlay.
- **Core has no runtime dependency** (owner: module, size S). ADR 0001 keeps @inlay-ts/core free of dependencies. The hook contract needs @opentelemetry/api, as an optional peer or only in @inlay-ts/ember and the bindings.
- **Document content and names are in reach of every hook** (owner: benchdog, size S). Benchdog redaction needs a rule that drops any inlay attribute outside an allow-list (kind, op type, counts), because records and presence hold content and person names.
- **No public signal for open, sync state or duration** (owner: module, size M). onChange gives counts only. The time to open a document and to settle (InlaySheetCollab.settled exists for the sheet only) has no hook.

## Open questions

- Should the hooks be in @inlay-ts/core (it would get its first dependency) or only in @inlay-ts/ember and the bindings?
- Does Dovetail plan to carry traceparent in an update frame? Without it a remote merge is a root event.
- Is the demo relay (relay/) in scope? It is a private Vercel deployment of @dovetail-ts/server, not a package.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
