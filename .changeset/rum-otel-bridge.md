---
'@benchdog-ts/rum': minor
---

The RUM core can be the OpenTelemetry tracer provider of the page. Give `trace` of
`@opentelemetry/api` to `createRum` as the `otel` option. A span that a library makes with the API
is then a span of the core: a child of the active interaction or route span, with the same consent
and redaction. The core does not import the API.
