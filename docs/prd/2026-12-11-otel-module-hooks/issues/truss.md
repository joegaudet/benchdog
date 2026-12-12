# truss: add OpenTelemetry hooks (Benchdog ADR-0001)

This issue comes from the assessment of the Workbench modules for Benchdog Observe.
The plan is the PRD "OpenTelemetry hooks in the Workbench modules" in the Benchdog repo.
The contract is ADR-0001 of Benchdog.

## Summary

Truss is planned as constraints, rules and step pipelines on OR-Tools CP-SAT for Ember and Rails, but the repo has no runtime code yet: @truss-ts/spec exports only SPEC_VERSION and the test-support package has one base harness. Every hook below is a design input for the PRD, which already plans a solve event, a run log and an HTTP solve endpoint; the scores describe the code today.

## Telemetry today

none in code. The PRD plans a solve event (state, runtime, threads, number of solutions) in a SolveMachine log, a conflict set size in an Explain log, and a RunLog table (docs/prd/2026-12-08-truss/index.html:447).

## Scores (7 of 21)

| Criterion | Score | Note |
| --- | --- | --- |
| operations | 0 | No operation exists in code. The plan has clear choke points: one solve call (POST /truss/solve and the Switchyard solve machine), one rule run with a run log, and pipeline steps. |
| seams | 0 | Nothing public exists to attach to. |
| propagation | not applicable | The module owns no boundary yet. The plan adds three: the HTTP solve endpoint on Node and Rack with a streamed response, the WASM solver (threads are opt-in), and retried rule actions; none is built. |
| conventions | 2 | From the plan only: the endpoint maps to the HTTP conventions, and the solve states and runtimes are small fixed sets for custom names (truss.solve); rule and group names are app-defined and must be attributes. |
| naming | 1 | Only the base harness (data-test-truss and data-state) and the spec version exist; state and rule names are planned. |
| privacy | 1 | From the plan: a run log keeps the value of each fact, so it can hold data of host app records, and a change request records the approver. Risky fields: fact values, record ids, rule expressions, the approver. |
| cost | 2 | From the plan: a solve is long and coarse, so a span is free; the reactive rules engine fires on events and could be hot, so a span for each fact is not safe. Not verified in code. |
| parity | not applicable | No port exists. The plan has a TS and a Ruby compiler of one JSON spec with shared conformance fixtures, which is the right place to make the span names equal. |
| testability | 1 | Only the base harness exists; the plan has conformance fixtures and an HTTP test for the stream, where span checks could go. |

## Hooks to add

| Name | Kind | Where | Attributes | Personal data |
| --- | --- | --- | --- | --- |
| `truss.solve` | span | `docs/prd/2026-12-08-truss/index.html:447` | `truss.spec.version`, `truss.solver.runtime`, `truss.solve.state`, `truss.solve.solutions`, `truss.solve.threads` | none |
| `POST /truss/solve` | span | `docs/prd/2026-12-08-truss/index.html:390` | `http.request.method`, `http.route`, `http.response.status_code` | the spec in the body can hold host data |
| `truss.explain` | span | `docs/prd/2026-12-08-truss/index.html:448` | `truss.conflict.size`, `truss.conflict.irreducible` | rule group names are app-defined |
| `truss.rule.run` | span | `docs/prd/2026-12-08-truss/index.html:294` | `truss.rule.trigger`, `truss.rule.outcome`, `truss.rule.attempt` | fact values, record ids |
| `truss.pipeline.step` | span | `docs/prd/2026-12-08-truss/index.html:595` | `truss.pipeline.variant`, `truss.pipeline.budget_exceeded` | none |
| `truss.change_request.approved` | event | `docs/prd/2026-12-08-truss/index.html:310` | `truss.spec.version`, `truss.impact.fixtures` | the approver |

## Gaps

- **No runtime code** (owner: module, size L). There is nothing to hook. Add the spans to the work items of the solve machine, the HTTP endpoint and the rules engine while they are built, so no retrofit is needed.
- **The run log and the trace are two records of one run** (owner: module, size M). The plan writes each run to a RunLog table. Decide now whether the table gets a trace id column, so a run in the control plane opens its trace in Benchdog.
- **The streamed solve response crosses a boundary** (owner: module, size M). POST /truss/solve streams each solution. The span must stay open for the stream on Node and Rack, and the Ruby gem needs the same names as TS; the conformance suite can check it.
- **Fact values are host data** (owner: benchdog, size S). A rule run must record names and outcomes only. Benchdog needs a redaction rule for truss.* attributes in case an app adds values.

## Open questions

- The PRD is a draft and the one-pager is in review: are the package names (solve-http, rules, pipeline) stable enough to name tracers after them?
- Does the or-tools gem give a solution callback that Ruby can use to add span events? The PRD has this as spike FW-1.
- Is a solve in the browser (WASM, single thread by default) run in a worker? If so, it is a boundary with the same question as the ELK worker of Spline.

## Rules of the contract

- Use the OpenTelemetry API of the language only. Do not add an SDK, an exporter or a Benchdog package.
- In an npm package, `@opentelemetry/api` is a peer dependency with a wide range.
- Export the tracer name of each package that makes spans.
- Keep ids, URLs and user text out of span names. Put no personal data in attributes.
- Do not add consent or redaction logic. Benchdog does that.
- Test the spans with `@harnessed-ts/otel`, and test the case with no provider.
