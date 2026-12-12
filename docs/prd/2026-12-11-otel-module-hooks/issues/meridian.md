# meridian: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Meridian is a declarative MapLibre map for Ember plus provider adapters (geocoding, places, routing, elevation, time zone, static map, IP location) selected by defineMeridian. Every provider call goes through one dispatcher and one HTTP client with an injectable fetch, so hooks are cheap and uniform, but there is no public event today, and the natural attributes (search text, coordinates, API keys in URLs) are personal data or secrets.

## Telemetry today

none. Errors are typed (MeridianError, ProviderError with provider and status) and the HTTP client already strips the query string from failure messages to keep keys and user text out.

## Scores (17 of 24)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 3 | defineMeridian wraps every capability function in one closure, createHttp.send is the single request path, map start-to-load is one method, and query() has one execute. |
| seams | 1 | AdapterOptions.fetch lets a host observe HTTP, and the map has per-instance @onLoad/@onError and MapLibre event args, but there is no hook on the dispatcher, so a capability call cannot be observed without wrapping the meridian object by hand. |
| propagation | 2 | Provider calls use the host's fetch, so context reaches the app's own proxy (baseUrl); for third-party hosts Benchdog must not inject traceparent (CORS). Tile and style requests are made inside MapLibre and are only reachable through the MapLibre options the host passes in @options (transformRequest is not referenced in the ember package). |
| conventions | 3 | CAPABILITY_FUNCTIONS is a fixed list of 14 names (geocoding.forward, routing.directions, ...) and each provider has a name: ideal low-cardinality span names with http client spans beneath. |
| naming | 2 | Capability and provider names are stable and harnesses exist for map, markers, popups and autocomplete; maps themselves have no name and no data-test attributes were found in the ember package. |
| privacy | 1 | Risky: geocoding and autocomplete text (addresses), coordinates of the user and of searched places, IP location results, route waypoints, and API keys as query parameters in the request URL. Capability, provider, result count and status are safe; the module already redacts URLs in its own errors but http spans will see the full URL. |
| cost | 2 | Provider calls are network-bound and debounced through query(), so a span is free; map move, mousemove and render events fire per frame and must never be hooked. |
| parity | not applicable | TypeScript only. |
| testability | 3 | recordingFetch and a conformance suite run every adapter against an injected fetch, query() registers a test waiter, and harnesses cover the map UI; an in-memory span exporter slots in directly. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `meridian.<capability>.<function> (e.g. meridian.geocoding.forward)` | span | `packages/core/src/define.ts:65` | `meridian.capability`, `meridian.provider`, `meridian.result.count`, `meridian.proxied`, `error.type` | query text, coordinates, waypoints, place ids |
| `meridian.provider.error` | event | `packages/core/src/http.ts:74` | `meridian.provider`, `http.response.status_code`, `error.type` | response body, request URL (key and user text in query) |
| `meridian.map.load` | span | `packages/ember/src/components/meridian-map.gts:205` | `meridian.map.lib (maplibre|custom)`, `meridian.map.style_host`, `meridian.map.load_ms`, `error.type` | style URL may hold a key; initial view state is a location |
| `meridian.map.error` | event | `packages/ember/src/components/meridian-map.gts:275` | `error.type`, `meridian.map.error_source (style|tile|source)` | tile and style URLs with keys |
| `meridian.query.abort` | breadcrumb | `packages/ember/src/query.ts:66` | `meridian.capability` | none |
| `meridian.unsupported_capability` | event | `packages/core/src/define.ts:76` | `meridian.capability`, `meridian.provider` | none |

## Gaps

- **No hook on the capability dispatcher** (owner: module, size S). defineMeridian is the single place every call passes (define.ts:65-79); one @opentelemetry/api span there, named from the fixed capability list, covers all adapters.
- **API keys and user text in provider URLs** (owner: benchdog, size M). Adapters put keys in query parameters and geocoding text in the URL; RUM's fetch spans must redact url.full/url.query for provider hosts and must not send traceparent to third-party origins.
- **Map lifecycle has only per-instance callbacks** (owner: module, size S). Time from start() to the load event, and style/tile errors, are not observable app-wide; add a meridian.map.load span and an error event in MeridianMap.
- **Tile and style requests are invisible** (owner: benchdog, size M). MapLibre fetches tiles in its own workers; decide whether resource timing is enough or a transformRequest-based hook is wanted (the module only passes @options through to MapLibre).
- **Coordinates policy** (owner: benchdog, size S). Decide if coarse location (rounded lat/lng, zoom level) is ever allowed as an attribute; default should be none.

## Open questions

- Should per-provider quota or billing signals (e.g. 429 counts by provider) be a metric rather than span events?
- Do @meridian-ts/draw, deck and wayback have operations worth hooks? Their sources were not read.
- Is @opentelemetry/api acceptable as a dependency of @meridian-ts/core, which is otherwise dependency-light? Not verified what core depends on.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
