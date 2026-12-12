# millwork: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Millwork is an in-process value layer: codecs that hydrate and serialize wire fields (money, dates, decimals, phones), editable shapes with change tracking, WarpDrive transformations, and a dev-time codegen CLI. It owns no network or process boundary and its work is per-field and synchronous, so spans do not fit; the one valuable signal is the invalid-wire-data report (onInvalid), which is already a public hook.

## Telemetry today

none. A global onInvalid(handler) receives {codec, raw, error} for each wire value that cannot be hydrated; the default is one console.warn per codec and raw value.

## Scores (11 of 21)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 1 | Hydrate/serialize are per-field and synchronous (events at most); contractHandler.request and checkout are the only bounded async operations, and both are thin. |
| seams | 2 | onInvalid is public and covers the key signal, but it is one global slot (it replaces the console warning and any other handler) and the report has no record type or field name. Serialize errors only throw. |
| propagation | not applicable | The module owns no boundary: contractHandler sits in the host's WarpDrive handler chain before Fetch and only reshapes the response. |
| conventions | 2 | Codec names (money, decimal, array:money) are stable and low cardinality, so millwork.codec.invalid with codec.name works; there is no OTel convention for data decoding. |
| naming | 2 | Codecs and shape classes are registered by name and fields carry names, but the invalid report does not include the field or resource type (registry and fields files only the file heads were read). |
| privacy | 1 | InvalidReport.raw is the raw wire value (could be a phone number, amount, address), and error messages from parse and serialize embed the value; only codec name and error class are safe. |
| cost | 1 | Hydrate runs per field per record on every read path, so nothing may be added to the success path; a hook is free only in the catch branch (reportInvalid) and in the per-request contractHandler. |
| parity | not applicable | TypeScript only. |
| testability | 2 | onInvalid is swappable per test and codegen takes injectable read/warn/format; pure functions make assertions easy, but there is no test-support package. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `millwork.codec.invalid` | event | `packages/core/src/codec.ts:117` | `millwork.codec.name`, `error.type`, `millwork.field.name (not available today)`, `millwork.resource.type (not available today)` | raw value and error message (both contain wire data) |
| `millwork.serialize.error` | event | `packages/core/src/codec.ts:123` | `millwork.codec.name`, `error.type` | TypeError message embeds the value |
| `millwork.contract.transform` | breadcrumb | `packages/contract/src/to-json-api.ts:124` | `millwork.contract.entity`, `millwork.contract.source (rest|graphql)`, `millwork.contract.resource_count` | none (entity names are schema names) |
| `millwork.shape.rollback` | breadcrumb | `packages/core/src/shapes/shape.ts:956` | `millwork.shape.name`, `millwork.shape.change_count` | change values (record count and paths only) |

## Gaps

- **onInvalid is a single global slot** (owner: module, size S). A Benchdog handler would displace the app's own handler and the default warning. Emit an OTel event on the active span inside reportInvalid (codec name and error class only) and leave onInvalid to the host.
- **Invalid report lacks field and resource context** (owner: module, size M). The codec does not know which record type and field it hydrates; the WarpDrive transformation does (transformation.ts:181) and could add them so a bad-data event is actionable.
- **Raw values in reports and error messages** (owner: benchdog, size S). Any bridge must drop report.raw and error.message by default; only codec name, field name and error type are safe to export.
- **No span-worthy operations** (owner: benchdog, size S). Record in the ADR that Millwork is event-only: hydrate is a hot per-field path, and request timing belongs to the WarpDrive/fetch spans.

## Open questions

- Is a per-request aggregate (count of invalid fields per response) more useful than one event per bad value? A list response can produce hundreds.
- Should the codegen CLI (a dev tool) be out of scope entirely? Assumed yes.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
