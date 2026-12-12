---
'@benchdog-ts/rum': minor
---

`@benchdog-ts/rum/web-sdk` is a new opt-in entry. `startWebSdk(options)` starts the official
OpenTelemetry web SDK as the tracer provider of the page, and sends its spans to the same
Collector with the same resource as the core. A Benchdog span processor applies the consent and
the redaction rules to each span. `benchdogSpanProcessor` and `benchdogResource` give them to a
provider that the app makes itself. The OpenTelemetry packages are optional peer dependencies.
The entry is about 19 kB gzip, and the main entry does not import it.
