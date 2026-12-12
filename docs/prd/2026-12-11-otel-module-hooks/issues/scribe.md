# scribe: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Scribe gives Ember a <Search> state over pluggable providers and a command palette, plus a command server (catalog, runs, jobs, history, undo/redo, search proxy) in TS, Rails, Django, FastAPI and Laravel. Operations are well bounded and command ids are validated stable identifiers; context can cross HTTP through host-controlled fetch/headers, but nothing carries it into queued jobs, and the search text is the main privacy risk.

## Telemetry today

none. No OTel or Benchdog code in the runtime packages (the OpenTelemetry hits are a lockfile and docs). SearchResult.tookMs reports engine time; the Rails controller logs errors to Rails.logger; the command log (X-Command-Seq) is an audit trail, not telemetry.

## Scores (22 of 27)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 3 | SearchState.run, PaletteMachine.perform, client.run/wait and the server's runCommand, startJob, undoOrRedo and searchResults are single functions around the work. |
| seams | 2 | SearchProvider is an interface a host can wrap, and onResult/onChange, palette onResult, client fetch and wait.onProgress are public; missing are a search error callback, a palette failure callback and any server-side hook. |
| propagation | 2 | HTTP is covered: client fetch and headers and provider fetch are host options, and the server is a fetch handler inside the host request. Jobs are not: the Run record stores no trace context, so poll-mode steps, ActiveJob, Celery and Laravel queue runs start new traces unless the queue's own instrumentation carries it. |
| conventions | 3 | Command ids match a strict pattern, provider names and index names are config, routes are fixed, and search maps to db.* (db.system.name = provider, db.collection.name = index, db.operation.name = search). |
| naming | 3 | Command ids, PaletteState and SearchPhase machine states, index names and data-test-scribe-* attributes are all stable. |
| privacy | 1 | Risky: SearchQuery.q (also in provider URLs and filter[q] query strings), filter values, hit documents and highlights, command arguments and context, scope (<kind>:<id>), results, search tokens, the actor. Separation is possible (command id, index, counts, status) but the query text travels in URLs that http spans capture. |
| cost | 3 | Search is debounced (200 ms) and aborted on retype, commands are user actions, and the server does one span per request; none are hot loops. |
| parity | 2 | All ports serve the same protocol routes (commands, runs, history, undo, search, tokens), but the code shape differs: one createServer in TS, a shared _core Service in Python, controllers in Rails and Laravel, and four different job backends. |
| testability | 3 | FakeSearchProvider, a fake command server, palette/search harnesses, injectable fetch and sleep, and begin/end hooks give full control for span assertions; a conformance package exists (not read). |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `scribe.search` | span | `packages/ember/src/search-state.ts:226` | `db.system.name (provider)`, `db.collection.name (index)`, `db.operation.name=search`, `scribe.search.page`, `scribe.search.per_page`, `scribe.search.total`, `scribe.search.took_ms`, `scribe.search.query_length`, `scribe.search.aborted`, `error.type` | q, filter and refinement values, hits; record the length, never the text |
| `scribe.command.run` | span | `packages/palette/src/machine.ts:491` | `scribe.command.id`, `scribe.command.source (local|server)`, `scribe.command.step_count`, `scribe.command.outcome`, `error.type` | args, context, result, scope ids |
| `scribe.command.wait` | span | `packages/commands-client/src/client.ts:206` | `scribe.command.id`, `scribe.run.status`, `scribe.run.poll_count` | run id is an id (attribute only) |
| `execute_command (server)` | span | `packages/server/src/server.ts:397` | `scribe.command.id`, `scribe.run.kind (sync|job)`, `http.response.status_code`, `scribe.command.replayed`, `scribe.log.seq` | arguments, context, actor |
| `scribe.job` | span | `packages/server/src/server.ts:370` | `scribe.command.id`, `scribe.run.status`, `scribe.job.mode (background|poll|queue)`, `messaging.operation.type=process` | result, error detail |
| `scribe.undo / scribe.redo` | span | `packages/server/src/server.ts:543` | `scribe.history.change_count`, `scribe.history.outcome (done|stale|not-writable)` | entry id, changed record ids |
| `scribe.palette.open` | breadcrumb | `packages/palette/src/machine.ts:334` | `scribe.palette.trigger` | none |
| `scribe.search.server` | span | `packages/server/src/server.ts:614` | `db.collection.name (index)`, `scribe.search.count`, `scribe.search.allowed` | q and filters in the body |

## Gaps

- **Trace context is not carried into jobs** (owner: module, size M). Run records have no trace fields, and poll mode executes steps inside later GET requests. Store traceparent on the run at enqueue and link or parent the job span from it, in all five servers.
- **Search text leaks through URLs** (owner: benchdog, size M). q is sent as a query string to providers and as filter[q] to the options route, so http client spans capture it; RUM redaction must scrub these URLs and the hook must record query length only.
- **No error or failure callbacks in the browser** (owner: module, size S). SearchState has onResult but no onError, and the palette has onResult but no failure hook; spans via @opentelemetry/api in run() and perform() close both without new options.
- **Server has no hook at all** (owner: module, size M). createServer and the Rails, Django, FastAPI and Laravel controllers expose no event or middleware around a command run; add API-only spans named by a fixed operation with scribe.command.id as an attribute.
- **Ports differ in structure and job backend** (owner: module, size M). The same hook list needs four placements (TS server, Python _core Service, Rails and Laravel controllers plus job classes); agree on one attribute set and cover it in the conformance suite.

## Open questions

- Is scribe.command.id safe in a span name ('scribe.command <id>')? Ids are a validated, registered set, so cardinality is bounded by the catalog.
- Should zero-result searches be an explicit event (scribe.search.empty)? Product analytics value versus query privacy.
- Do ActiveJob, Celery and Laravel queue instrumentations in benchdog-otel already propagate context? If so the job gap is only the TS poll mode and thread backends.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
