# Traces and Logs

## Search the traces

The Traces page finds the traces of the last 7 days with a span that matches: a part of the
span name, the service, the error status, or a minimum duration. `GET /observe/traces` is the
same search.

The trace page shows the spans as a waterfall: each child under its parent, with a bar for its
time in the trace. The logs of the trace are under it.

## Search the logs

The Logs page finds the log records by text in any letter case. A log with a trace id links to
its trace. Add the trace ids to your logs with `traceFields` (Node), `log_tag` (Ruby) or
`TraceFilter` (Python).

## AI spans

A model call is a span with the OTel GenAI conventions. `traceModelCall` from
`@benchdog-ts/otel` makes one. Marquetry calls it, and any model client can.

```ts
import { traceModelCall } from '@benchdog-ts/otel'

const answer = await traceModelCall(
  { provider: 'anthropic', model: 'claude-sonnet-5-5', input: messages },
  () => client.messages.create({ model: 'claude-sonnet-5-5', messages, max_tokens: 1024 }),
  r => ({
    responseModel: r.model,
    inputTokens: r.usage.input_tokens,
    outputTokens: r.usage.output_tokens,
    output: r.content,
  }),
  { prices: { 'claude-sonnet-5-5': { input: 3, output: 15 } } },
)
```

- The span has the provider, the model, the tokens, the finish reasons and
  `benchdog.gen_ai.cost_usd` (from your prices, in USD for 1M tokens).
- The messages go in the span only with `captureContent: true`. The exporter then redacts them
  with the Observe rules.
- The Traces page sums the AI spans for each model: calls, errors, tokens, cost and latency. The
  waterfall shows the model, the tokens and the cost of each AI span.
