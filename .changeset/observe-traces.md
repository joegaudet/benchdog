---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/otel': minor
'@benchdog-ts/dashboard': minor
---

Add trace search, log search and AI spans. The Observe stores have `searchTraces` (by span
name, service, errors and duration) and `aiUsage` (the AI spans for each provider and model:
calls, errors, tokens, cost and mean latency). The admin API serves `GET /observe/traces` and
`GET /observe/ai`. `@benchdog-ts/otel` has `traceModelCall`, which makes a client span with the
OTel GenAI conventions and the cost; the messages are opt-in, and the exporter redacts them.
The dashboard has the traces page (search and AI models), the trace page (a waterfall with the
model, tokens and cost of each AI span, and the logs of the trace) and the logs page, with a
link from each log to its trace.
