# kiln: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Kiln is a host app: one Ember app for reviewing stacked GitHub pull requests, built as an Electron desktop app and as a PWA, with a small auth worker on Vercel. It does not use Benchdog at all today (no flags, no RUM, no benchdog-otel). Dogfooding Observe is mostly a browser job, and the two content security policies are the main obstacle: the PWA may connect only to api.github.com and the Kiln server, and the desktop page may connect to nothing.

## Telemetry today

none from Benchdog or OpenTelemetry: no @benchdog-ts/* and no @opentelemetry/* dependency in any package.json. The worker writes one access line for each request through an injected log (worker/src/routes.ts:49) and the desktop main process logs refused IPC channels (desktop/src/router.ts:204).

## Scores (18 of 24)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 3 | Every call outside the page goes through the Host interface, every GitHub call through one send function, every worker request through handle, every desktop call through one IPC handler, and the loads and the sign-in are Switchyard machines. |
| seams | 2 | The GitHub client takes fetch as an option and the app gives it globalThis.fetch bound at the start, so a RUM fetch patch works in the PWA if it is in place before the host service starts; the worker takes log and now. On the desktop the page makes no fetch, so RUM sees no request there. |
| propagation | 1 | PWA to worker: the preflight allows only the content-type header, so traceparent is refused. Desktop page to main process: invoke(channel, payload) has no place for context. PWA to api.github.com is a third party and must not get traceparent. Both policies also block an OTLP endpoint. |
| conventions | 3 | GitHub calls map to the HTTP client conventions, the worker to HTTP server, the IPC channels are a fixed list that fits rpc.method, and the route has a path template. |
| naming | 3 | Fixed IPC channel names, named routes, and state classes for each machine (PrLoadState, SignInState). |
| privacy | 1 | Risky fields: the bearer token header, the owner, repo and number in the route URL and in each REST path (private repo names), GraphQL variables, the account login, the device user code, pull request titles and diff text, and error messages that hold the path. The route template and the channel name separate cleanly. |
| cost | 2 | The hooks sit on network and IPC calls, which are coarse; the diff and list rendering paths were not verified. |
| parity | not applicable | TypeScript only. |
| testability | 3 | fetch, the token, the clock and the log are injected, a FakeHost answers tests (named in host.ts; fake-host.ts was not opened), and the app tests run on Harnessed. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `{method} (GitHub client)` | span | `packages/github/src/client.ts:105` | `http.request.method`, `server.address`, `http.response.status_code`, `url.template`, `kiln.github.api`, `github.rate_limit.remaining`, `error.type` | authorization header, owner and repo in the path, GraphQL variables |
| `kiln.ipc {channel}` | span | `desktop/electron/main.ts:119` | `rpc.system`, `rpc.method`, `error.type` | the payload (query, variables, account login) |
| `{method} {route} (auth worker)` | span | `worker/src/routes.ts:35` | `http.request.method`, `http.route`, `http.response.status_code` | the OAuth code and the tokens in the body |
| `route pr` | span | `app/app/route-map.ts:12` | `http.route`, `kiln.pr.tab`, `kiln.build` | owner, repo and number in the URL |
| `kiln.pr.load` | span | `packages/pr/src/load-machine.ts:87` | `kiln.pr.load.state`, `error.type` | none |
| `kiln.sign_in.state` | event | `packages/web/src/sign-in.ts:156` | `state.machine`, `state.from`, `state.to` | none |
| `kiln.operation` | span | `packages/host/src/host.ts:75` | `kiln.operation.kind`, `kiln.operation.state` | repo name |

## Gaps

- **Kiln has no Benchdog dependency** (owner: module, size M). Add @benchdog-ts/rum to the app and start it before the host service binds fetch (app/app/services/host.ts:97). Flags are optional: Kiln has no flag today.
- **Both content security policies block the exporter** (owner: module, size M). The PWA policy allows connect-src only for api.github.com and the Kiln server (packages/web/src/pwa-build.ts:29), and the desktop policy is connect-src 'none' (desktop/src/protocol.ts:53). The PWA needs the Collector origin in the policy or a relay route on the worker; the desktop needs a new IPC channel so the main process exports.
- **The worker refuses traceparent and has no SDK** (owner: module, size S). The preflight allows only content-type (worker/src/routes.ts:177). Add the trace headers (corsAllowHeaders of @benchdog-ts/otel) and start benchdog-otel in the Vercel entry; the propagate option of RUM must name the worker and not api.github.com.
- **IPC has no trace context** (owner: module, size M). A desktop trace stops at the page. The payload of kiln.invoke needs a context field, and the main process needs benchdog-otel to make the GitHub client spans.
- **Private repo names and logins are in every URL** (owner: benchdog, size M). The route and the REST paths hold owner, repo and number. Observe rules must reduce URLs to templates and drop the login before export; Kiln has no consent screen.
- **RUM has no transport that works under connect-src 'none'** (owner: benchdog, size S). RumOptions.transport exists (benchdog/packages/rum/src/index.ts:30), so the desktop build can give a function that sends the OTLP body over IPC. This needs a documented recipe and a test.

## Open questions

- Which Collector would Kiln send to? The PWA is public for any GitHub user, so the data of other people's private repos would go to a Workbench Benchdog.
- Is consent needed in the PWA and the desktop app before any export, and where does the choice live (preferences service)?
- Should the Electron main process be a second service (kiln-desktop-main) or part of the page's service?
- The tracker server and its database (packages/db) are not built: should they get benchdog-otel from the first commit?

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
