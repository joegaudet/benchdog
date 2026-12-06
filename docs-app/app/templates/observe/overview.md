# Observe

Benchdog Observe adds product analytics, experiments, consent, front-end RUM, traces, logs,
errors, session replay and alerts to Benchdog. It uses the same dashboard, the same roles and
the same audit as the flags.

Benchdog does not try to win on storage. OpenTelemetry and ClickHouse already work. Benchdog
wins on integration:

- Each flag check is an attribute on the active span (`feature_flag.<key>`).
- A click in the browser is the root of one trace, through the backend and into its jobs.
- Ember route transitions are spans, and Switchyard state changes are breadcrumbs.
- Harnessed selectors (`[data-test-save]`) name the elements in spans and in replays.
- Model calls are AI spans with the OTel GenAI conventions.

## The data path

```text
browser (@benchdog-ts/rum)        backends (Node, Ruby, Python)
  OTLP/HTTP JSON  ───────────►  OTel Collector  ◄─────────── OTLP
                                  │ redaction (the rules from Benchdog)
                                  │ tail sampling
                                  ▼
                               ClickHouse  ◄── admin API query routes ◄── dashboard
```

- All SDKs send OTLP. An app that already uses OpenTelemetry works with no Benchdog SDK.
- The environment is the resource attribute `deployment.environment.name`.
- The redaction rules live in Benchdog. The SDKs apply them before data leaves the process,
  and the Collector applies them again.

## The parts

| Part                                      | What it does                                           |
| ----------------------------------------- | ------------------------------------------------------ |
| `@benchdog-ts/observe`                    | The ClickHouse schema and stores, the Collector config |
| `@benchdog-ts/rum`                        | The browser core: errors, vitals, spans, events        |
| `@benchdog-ts/rum/replay`                 | Session replay with rrweb, loaded only when it records |
| `@benchdog-ts/otel`, gem and wheel        | OpenTelemetry for Node, Ruby and Python                |
| `@benchdog-ts/stats`                      | The experiment statistics                              |
| `benchdog collector-config`, `sourcemaps` | The CLI commands                                       |

## The pages

1. [Self-host](self-host.md): the Collector, ClickHouse, retention and backups.
2. [Events](events.md): typed analytics events and the events file.
3. [Privacy](privacy.md): consent, redaction and data requests.
4. [Experiments](experiments.md): metrics, guardrails and the statistics.
5. [RUM](rum.md): the browser core and the router spans.
6. [Backends](backends.md): Node, Ruby, Python, jobs and logs. Go, Java and .NET.
7. [Errors](errors.md): issues, states and source maps.
8. [Traces and Logs](traces-and-logs.md): the waterfall, the search and the AI spans.
9. [Replay](replay.md): session replay and its masks.
10. [Alerts](alerts.md): rules and channels.
11. [Testing](testing.md): the harnesses for Observe code.
