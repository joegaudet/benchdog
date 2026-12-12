# ember-joinery: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Joinery is a shadcn-style component library for Ember on a headless primitives layer, with add-ons for auth sessions, file upload, data table and more. Most of it is presentational and already covered by Benchdog RUM interaction spans plus stable data-slot / data-test-jn-part attributes; the operations worth their own spans are in the auth package (sign-in, callback, token renew in authFetch) and file upload, and those have only partial public seams.

## Telemetry today

No OTel. A Benchdog binding exists for identity, not telemetry: each auth adapter is documented as a Benchdog SessionBridge (token, subscribe, signIn, signOut) for authz.connect of @benchdog-ts/ember, with no import of Benchdog. Dev warnings go through @ember/debug.

## Scores (19 of 24)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 2 | Auth sign-in, sign-out, callback, 401-renew-retry and per-file upload are well bounded; the hundreds of UI components have no operation beyond the user interaction itself. |
| seams | 2 | adapter.subscribe, authFetch's fetch and onUnauthorized options, the host-supplied UploadFn and per-component @onOpenChange/@onValueChange exist today, but there is no global observer for overlays, and renew attempts and sign-in errors are not surfaced. |
| propagation | 3 | authFetch wraps a host-given fetch and keeps headers, and uploads are a host function, so Benchdog's fetch instrumentation carries context; provider SDK calls and redirects are outside the module. |
| conventions | 2 | auth.sign_in with provider name, transport and AuthErrorCode map to stable names and error.type; uploads map to http; UI state changes have no OTel convention and need custom names. |
| naming | 3 | Every part carries data-slot, data-state and data-test-jn-part, kept up to date by the part system, and each component has a harness; ideal targets for RUM interaction naming. |
| privacy | 2 | Risky: AuthUser (id, name, email, picture), bearer token, returnTo and callback URLs (code/state query), onUnauthorized url, file names, command/combobox selected values and typed text. Provider, transport, method and error code are cleanly separate. |
| cost | 2 | Auth and upload are cold; ControllableState.set runs for every slider tick and input change, and authFetch wraps every API call, so hooks there must be events on rare branches (open/close, 401) only. |
| parity | not applicable | TypeScript only. |
| testability | 3 | A harness per component, a memory auth adapter, auth test-support and an injectable fetch give direct seams (memory adapter and upload test-support only the file heads were read). |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `auth.sign_in` | span | `packages/auth/src/session.ts:101` | `auth.provider`, `auth.transport (bearer|cookie)`, `auth.method (password|passkey|redirect)`, `auth.outcome`, `error.type (AuthErrorCode)` | returnTo, email, user id |
| `auth.callback` | span | `packages/auth/src/session.ts:119` | `auth.provider`, `auth.outcome`, `error.type` | callback URL carries code and state: never record the URL |
| `auth.token.renew` | event | `packages/auth/src/auth-fetch.ts:57` | `auth.provider`, `auth.renew.success`, `http.response.status_code` | token, request URL |
| `auth.unauthorized` | event | `packages/auth/src/auth-fetch.ts:61` | `auth.provider`, `auth.transport` | url argument of onUnauthorized |
| `auth.session.change` | breadcrumb | `packages/auth/src/session.ts:90` | `auth.session.status (unknown|signed-out|signed-in)`, `auth.signed_out_elsewhere` | AuthUser fields |
| `joinery.upload` | span | `packages/file-upload/src/-private/upload-actor.ts:47` | `joinery.upload.state (done|failed)`, `joinery.upload.retry`, `file.size`, `error.type` | file name |
| `joinery.overlay.open_change` | breadcrumb | `packages/primitives/src/controllable-state.ts:77` | `joinery.component (dialog|sheet|popover|...)`, `joinery.state.name (open)`, `joinery.open` | none for open state; value states can hold user input, so restrict to name=open |

## Gaps

- **Auth flow emits nothing** (owner: module, size M). Session.signIn/signOut/handleCallback and authFetch's renew-and-retry are silent; add @opentelemetry/api spans and events with provider, transport and AuthErrorCode. This is the highest-value hook in the module.
- **RUM should name interactions from data-slot / data-test-jn-part** (owner: benchdog, size M). The part system already stamps stable identifiers on every element; teaching the RUM interaction span to read them covers nearly all components with no module change.
- **No global open/close observer** (owner: module, size S). @onOpenChange is per component; a breadcrumb in ControllableState.set limited to states named 'open' would give dialog and sheet breadcrumbs without touching hot value states.
- **Copied components escape package hooks** (owner: benchdog, size S). `npx ember-joinery add` copies component source into the app, so hooks in copied files drift; keep hooks in primitives/auth/file-upload packages that stay as dependencies (which files the CLI copies was not verified).
- **Upload span needs the host's UploadFn to be traced** (owner: module, size S). UploadActor.upload only awaits a host promise; wrap it in a span so progress, retry and abort are visible even when the host uses XHR.

## Open questions

- Should the SessionBridge contract (identity) and the telemetry hooks share one package boundary, or stay separate as the ADR implies?
- Does the CLI copy primitives too, or only the styled layer? Not verified; it changes where hooks can live.
- Are toast errors (toaster) wanted as breadcrumbs? They often carry user-facing text; toaster source was not read.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
