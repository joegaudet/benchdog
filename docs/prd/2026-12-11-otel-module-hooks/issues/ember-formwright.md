# ember-formwright: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Formwright renders Ember forms on a Switchyard state machine (validate, save, reset) and ships an Idempotency-Key protocol: a browser key per save plus server middleware in TS, Ruby, Python and PHP (and Go, .NET, Java). Both halves have one clear choke point, and the server engines already emit a uniform onEvent/on_event with type, method, path and duration, so Benchdog can attach to the servers today; the browser form has lifecycle callbacks per form but no global seam.

## Telemetry today

No OTel code. The only OpenTelemetry mention is python/formwright-idempotency/pyproject.toml:79-82: a [tool.uv] constraint-dependencies pin 'opentelemetry-api<1.46'. It is a resolver constraint for the dev/test environment, not a dependency of the package (dependencies = []): FastAPI (a dev dependency) pulls opentelemetry-api in transitively (uv.lock:360,383; locked at 1.45.3), and the comment says FastAPI 0.165 calls opentelemetry._logs.get_logger with the 1.45 argument shape, so 1.46 makes every FastAPI request fail in the tests. The package makes no spans. Existing diagnostics: the idempotency engines emit IdempotencyEvent (type, method, path, storeKey, duration) to onEvent/on_event, default console/logger lines; the form exposes data-status and lifecycle callbacks.

## Scores (24 of 27)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 3 | runSubmit (validate, willSubmit, save tree) and save() bound the browser work; engine.begin/finish/abort bound the server work. |
| seams | 2 | Server: onEvent covers every outcome with duration, but it is a single slot that replaces the default logger. Browser: willSubmit/didSubmit/failedSubmit/didNotSubmit are per-form args, with no app-wide subscribe and no validation-duration signal. |
| propagation | 3 | The form never does HTTP itself: the host's onSubmit/adapter or the WarpDrive handler chain sends the request, so Benchdog's fetch instrumentation carries traceparent; the server middleware calls next() in the request context. |
| conventions | 2 | Machine states and the ten event types give stable names; the event's path is the raw request path (ids inside), so it must be an attribute or replaced by http.route, never part of a name. |
| naming | 3 | Forms have @name (data-test-fw-form), fields have dotted paths (data-test-fw-path), status is a real-enums enum, and Submission/Validity are named machine states. |
| privacy | 2 | Risky: field values (onChange path,value,model), the model, validator error messages (may echo input), Idempotency-Key, request body, Authorization-derived scope. Names, paths, counts and outcome are cleanly separable; storeKey is already a hash. |
| cost | 3 | Submit and one-per-request middleware are cold, coarse paths; commit() per keystroke is the only hot path and should get at most a breadcrumb, not a span. |
| parity | 3 | TS, Ruby, Python and PHP engines all emit the same event (type, method, path, store key, duration) through an on_event option; Go, .NET and Java ports exist but were not verified. |
| testability | 3 | FormHarness drives submits in tests; the engine takes an injectable store and onEvent, and a conformance package runs every port (conformance sources not opened; memory-store head only). |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `formwright.submit` | span | `packages/ember/src/components/form.gts:449` | `formwright.form.name`, `formwright.submit.outcome (saved|invalid|cancelled|failed)`, `formwright.form.nested_count`, `formwright.auto_submit`, `error.type` | none if limited to names and outcome; never the model or error text |
| `formwright.validate` | span | `packages/ember/src/components/form.gts:408` | `formwright.form.name`, `formwright.validation.valid`, `formwright.validation.error_count`, `formwright.validation.invalid_paths` | error messages may echo field values; record paths and counts only |
| `formwright.save` | span | `packages/ember/src/components/form.gts:499` | `formwright.form.name`, `formwright.form.path`, `formwright.idempotency.key_reused`, `formwright.idempotency.retry`, `error.type` | idempotencyKey (treat as a request secret; do not record) |
| `formwright.reset` | event | `packages/ember/src/components/form.gts:535` | `formwright.form.name`, `formwright.form.dirty` | none |
| `idempotency.<type> (claimed|replayed|saved|released|in-progress|key-reused|missing-key|invalid-key|too-large|anonymous-scope)` | event | `packages/idempotency/src/engine.ts:237` | `idempotency.outcome`, `http.request.method`, `http.route`, `idempotency.duration_ms`, `idempotency.store_key_hash` | raw path may hold ids (use http.route); never the Idempotency-Key header or scope |
| `idempotency.store claim|complete|release` | span | `packages/idempotency/src/engine.ts:280` | `db.system.name`, `db.operation.name`, `idempotency.claim.outcome` | none (key is hashed) |
| `formwright.upload` | span | `packages/file-upload/src/index.gts:252` | `formwright.form.name`, `file.size`, `http.request.body.size`, `formwright.upload.outcome` | file name |

## Gaps

- **No app-wide browser seam for submit/validate** (owner: module, size M). Lifecycle callbacks are per <Form> args, so a host cannot observe all forms without touching each template. Add @opentelemetry/api spans in runSubmit/validate/save (or a global subscribe) so they nest under the RUM interaction span.
- **onEvent is a single slot and carries the raw path** (owner: module, size S). Setting onEvent replaces the default warn/logger handler, and the event has path but no route template. Emit an OTel span event on the active span inside emit() in all ports and keep onEvent for the host.
- **Server bridge for idempotency events** (owner: benchdog, size S). Until the module emits OTel, benchdog-otel packages can ship a ready on_event adapter per language that adds the event to the current server span (outcome, duration, hashed key).
- **Replay is invisible in the browser trace** (owner: module, size S). The form does not record that a response was replayed (the replay header) or that a retry reused a key; add these as attributes on formwright.save.
- **Go, .NET and Java ports not assessed** (owner: benchdog, size S). The hook contract names TS, Ruby, Python and PHP only; decide whether the three extra idempotency ports get the same event hook.

## Open questions

- Should formwright.submit carry the form @name as an attribute only, or also in the span name? Names are developer-set and low cardinality, but the default is 'form'.
- Is the Idempotency-Key acceptable as a (hashed) attribute to join browser and server spans, or is traceparent enough?
- Do the Go, .NET and Java idempotency ports expose the same on-event option? Not verified.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
