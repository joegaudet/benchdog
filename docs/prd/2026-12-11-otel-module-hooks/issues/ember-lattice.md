# ember-lattice: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Lattice is a grid engine for Ember (a TanStack Table/Virtual port) with server row models that load blocks through a DataSource, a wire protocol answered by TS (Kysely), Ruby (ActiveRecord) and Python (SQLAlchemy) handlers, and a collab op-log server for sheets. The data path has clean choke points (BlockCache.load, DataSource.getRows, createRowsHandler) and host-controlled fetch/headers, but there are no public events for loads, and render/scroll paths are too hot for spans.

## Telemetry today

none for OTel or Benchdog. The ported TanStack core has opt-in debug timing in tableMemo (debugAll/debugRows flags, dev builds only); row models expose a tracked pending count.

## Scores (17 of 27)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 3 | Block load, getRows, the rows handler and collab join/submit are each one function that starts and ends the work. |
| seams | 1 | A host can wrap its DataSource or pass a fetch, and the engine has onSortingChange-style options, but onLoad/onPending are internal to the row model and there is no load, error or export event to subscribe to. |
| propagation | 2 | HTTP: headers and fetch are host options and the server handler is a pure function inside the host's request, so context flows. WebSocket collab: the host owns the Transport, but ClientMessage has a fixed v1 shape with no field for trace context, so submit ops cannot link client to server. |
| conventions | 2 | Names like lattice.rows.load and db client spans are obvious; sort/group columns and range are low-cardinality attributes. The grid has no registered name, so spans cannot say which grid without a host-given id. |
| naming | 1 | Elements are addressed by ARIA roles and harnesses; column ids are stable, but a grid or data source has no name (only the url), and no data-test attributes were found in the grid template. |
| privacy | 2 | Risky: request.search (global filter text), filter values, group keys, cell values and collab ops/notes, row ids. Column ids, ops, counts, ranges and dialect are safe and separate from values. |
| cost | 2 | Block loads, exports and server queries are coarse; setRange runs after every render and the virtualizer/engine memos are hot loops that must not get spans (the core index of virtual was only the file heads were read). |
| parity | 2 | TS createRowsHandler, Ruby Query#call and Python RowsQuery.respond are the same single entry per request, and all three have a collab doc server; no PHP port. Ports' collab entry points were only the file heads were read. |
| testability | 2 | fetch, Transport and now() are injectable, GridHarness drives the UI, and a protocol conformance dataset exists (only the file heads were read); nothing asserts telemetry yet. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `lattice.rows.load` | span | `packages/data/src/block-cache.ts:74` | `lattice.block.index`, `lattice.block.size`, `lattice.rows.returned`, `lattice.rows.count`, `lattice.request.sort_columns`, `lattice.request.group_depth`, `lattice.request.has_filter`, `lattice.load.aborted`, `error.type` | search text, filter values, group keys |
| `lattice.rows.query` | span | `packages/server/src/rows.ts:273` | `db.system.name`, `db.collection.name`, `lattice.request.kind (flat|group|pivot|tree)`, `lattice.rows.returned`, `lattice.request.cursor` | filter values and search are SQL parameters; do not copy into attributes |
| `lattice.rows.invalid_request` | event | `packages/server/src/rows.ts:275` | `lattice.protocol.error_count`, `lattice.protocol.error_codes` | error detail may echo client input |
| `lattice.collab.submit` | span | `packages/server/src/collab/server.ts:142` | `lattice.collab.op_count`, `lattice.collab.op_types`, `lattice.collab.outcome (ack|reject)`, `lattice.collab.seq` | docId, clientId, cell values, notes |
| `lattice.collab.drop` | event | `packages/collab/src/session.ts:33` | `lattice.collab.op_count`, `lattice.collab.reason` | ops contain cell values |
| `lattice.export` | span | `packages/export/src/index.ts:9` | `lattice.export.format (csv|xlsx|pdf)`, `lattice.export.rows`, `lattice.export.columns` | none if counts only (file content is user data) |

## Gaps

- **No public load/error events on the row models** (owner: module, size M). onLoad/onPending are wired internally (server.ts:224-247). Add @opentelemetry/api spans in BlockCache.load and the mutate path, or a public onLoad/onError option, so loads nest under the scroll or sort interaction.
- **Collab wire has no slot for trace context** (owner: module, size M). ClientMessage/ServerMessage v1 are fixed shapes mirrored in three languages; an optional meta.traceparent on submit (ignored by old servers) is needed before client and server collab spans can link.
- **Grids and data sources have no stable name** (owner: module, size S). Without a @name or source id, every grid's spans look alike; add an optional name carried as lattice.grid.name.
- **Server handlers are silent in all three ports** (owner: module, size M). createRowsHandler, Lattice::Grid::Query#call and RowsQuery.respond make no span; add an API-only internal span with request kind and row count in each port.
- **Hot paths need an explicit no-span rule** (owner: benchdog, size S). Document that render, setRange, virtualizer and engine memo paths get no spans; sort/filter interactions are already covered by RUM interaction spans plus lattice.rows.load.

## Open questions

- Nothing is on npm yet (README): is it acceptable to add @opentelemetry/api as a dependency of @ember-lattice/data before 1.0?
- Should client-side sort/filter/group of large arrays (client row model) get a span when it exceeds a duration threshold? Not measured.
- Do the Ruby and Python collab servers accept unknown keys on messages? Not verified; it decides whether a traceparent field is backward compatible.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
