# lumberyard: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Lumberyard is a host app: a Hono server with a Dovetail server and Postgres, and an Ember app, for comment threads and co-edited notes on Skillsaw pages, one tenant for each GitHub organization. It uses Benchdog for feature flags only: the server evaluates with @benchdog-ts/core and the app shows the values through @benchdog-ts/ember with live: false. It has no RUM, no benchdog-otel and no OpenTelemetry, but it is the easiest dogfood target in the family: browser and API are same-origin, the server is one Hono app with injected log and onError, and there is no content security policy in the way.

## Telemetry today

Benchdog flags only: evaluate() of @benchdog-ts/core on the server (server/src/flags.ts:5) and the benchdog service of @benchdog-ts/ember in the app (app/app/services/flags.ts:43, app/config/environment.js:18). No RUM, no @benchdog-ts/otel, no OpenTelemetry. Logging is console.log and console.error through the log and onError options (server/src/app.ts:140).

## Scores (19 of 24)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 3 | One Hono app holds every route, the cron jobs are one route with a job name, a publish has one start, the Dovetail server is made in one place, and the app sends every request through ApiService.fetch. |
| seams | 2 | Hono middleware, the log and onError options and the global fetch of the app let Benchdog attach with a few lines in the entry files. The flags are the exception: the server calls evaluate() directly, so there is no onEvaluation hook to give flagChecked. |
| propagation | 2 | Browser to server is a same-origin fetch, so traceparent passes with no CORS change. Context is lost in the background work (waitUntil), in the interval jobs and on the Dovetail WebSocket; the bus between instances was not verified. |
| conventions | 3 | HTTP server routes with templates, a pg pool for the db conventions, flag evaluation for feature_flag, and named Ember routes. |
| naming | 3 | Named routes, declared flag keys on both sides and named cron jobs; the app has harness tests (app/tests/harnesses, listed and not opened). |
| privacy | 1 | Risky fields: the org slug (the tenant) and the page id path in each URL, the GitHub login in the flag actor and in a log line, the session cookie, API tokens, comment text and note content. Route templates separate the ids, but every span of a tenant names the tenant unless it is redacted. |
| cost | 2 | Request, job and publish hooks are coarse; the Dovetail update path for notes is hot and should get counts, not spans (not verified in code). |
| parity | not applicable | TypeScript only. |
| testability | 3 | createKb takes the config, the database (PGlite in tests), the bus, log and onError, so a test can start the server with the in-memory span exporter of @benchdog-ts/otel (benchdog/packages/otel/src/index.ts:49); the app has acceptance tests, one for flags. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `{method} {route} (Hono)` | span | `server/src/app.ts:392` | `http.request.method`, `http.route`, `http.response.status_code`, `lumberyard.tenant` | org slug, page id path, session cookie |
| `feature_flag.evaluation` | event | `server/src/flags.ts:67` | `feature_flag.key`, `feature_flag.result.variant`, `feature_flag.provider.name` | the login in the actor attributes |
| `lumberyard.publish` | span | `server/src/publish.ts:66` | `lumberyard.publish.state`, `error.type` | repo name, note title, pull request number |
| `lumberyard.job {job}` | span | `server/src/app.ts:454` | `lumberyard.job.name` | none |
| `db query (pg)` | span | `server/src/db.ts:88` | `db.system.name`, `db.operation.name`, `db.collection.name` | query parameters hold comment text and logins |
| `route (Ember)` | span | `app/app/router.ts:12` | `http.route` | org slug and page id in the URL |
| `lumberyard.index.reload` | span | `server/src/app.ts:386` | `lumberyard.index.pages.changed` | none |
| `lumberyard.dovetail.session` | event | `server/src/app.ts:289` | `lumberyard.room.kind` | room name holds the tenant and the note id |

## Gaps

- **No RUM in the app** (owner: module, size S). Add @benchdog-ts/rum and call createRum at boot. The API is same-origin, so interaction, route and fetch spans join the server trace with no CORS work.
- **No benchdog-otel on the server** (owner: module, size M). Call startBenchdogOtel before createKb in server/src/main.ts and server/src/vercel.ts, add the Hono and pg instrumentations, and send log and onError through it. On Vercel the export must flush inside waitUntil.
- **Flag evaluations make no telemetry** (owner: module, size S). server/src/flags.ts calls evaluate() directly. Use a client with onEvaluation: flagChecked (benchdog/packages/core/src/client.ts:30), or call flagChecked after each evaluate; in the app the payload is computed by the server with live: false, so the browser records no exposure either.
- **Background work loses the trace** (owner: module, size M). The waitUntil work (server/src/app.ts:373), the interval jobs (server/src/app.ts:814) and the cron route start outside any request context. Wrap them with enqueueJob and runJob of @benchdog-ts/otel or a root span for each job.
- **Tenant and login are in every record** (owner: benchdog, size M). Observe rules must turn the org slug and the page id into attributes that can be dropped, and remove logins; a tenant may not want its page paths in a shared Benchdog.
- **PGlite is not instrumented** (owner: module, size S). The pg instrumentation covers production; in dev and tests the database is PGlite, so db spans are missing there. Not verified.

## Open questions

- Does Lumberyard have a Benchdog environment to send to? The app reads flags from its own server, not from the Benchdog API.
- Is tenant data (org slug, page paths) allowed in the Workbench Benchdog, or must each tenant opt in?
- The Dovetail server is a library inside the process: will Dovetail make its own spans, or should Lumberyard wrap the room events?
- Node runs the server from TypeScript source (node src/main.ts): does the OTel auto-instrumentation load order work without a --import flag? Not verified.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
