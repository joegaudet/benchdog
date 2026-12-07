---
'@benchdog-ts/otel': minor
---

Add the code origin, the log caller, backend issues and `Server-Timing` (OBSERVE.md 0.6,
section 11).

- Entry spans, job spans and the spans of the new `traced(name, fn)` get `code.function.name`,
  `code.file.path`, `code.line.number` and `code.column.number`. The paths are relative to
  `projectRoot`. `tracedRoute(handler)` gives the route of an Express, Fastify or Hono handler to
  the server span. Set `codeOrigin: false` to turn this off.
- `benchdogPinoMixin()` gives pino the trace ids and, at warn and above, the code origin of the
  caller. Set `logCodeOrigin: 'all'` for all levels, or `false` for none.
- A span exception writes an error record with `benchdog.fingerprint` and `benchdog.frames`. The
  admin API groups these records into issues. The frames have 5 redacted context lines from the
  file on disk. Set `contextLines: false` to send no source text.
- The resource has `vcs.repository.url.full` and `vcs.ref.head.revision`, from the options
  `repositoryUrl` and `commit` or from the environment.
- `serverTiming()` (Express, Connect, Fastify) and `honoServerTiming()` add
  `Server-Timing: traceparent` to HTML responses.

The code origin and the context lines are on by default. To go back, set `codeOrigin: false` and
`contextLines: false`.
