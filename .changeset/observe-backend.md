---
'@benchdog-ts/otel': minor
---

Add `@benchdog-ts/otel`, a thin Benchdog layer on the OpenTelemetry JS SDK for Node. It has
OTLP/HTTP export with redaction, flag checks on spans (`flagChecked`), trace ids for log lines
(`traceFields`), CORS headers, the incoming trace context, and job context (`enqueueJob`,
`runJob`).
