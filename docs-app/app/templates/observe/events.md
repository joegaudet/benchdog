# Events

An analytics event is an OTel log record with an event name and typed attributes. One pipeline
carries the events, the logs and the traces.

## The events file

`benchdog.events.json` in your app repository names each event and its properties. Upload it
on the dashboard page Events → Upload the events file, or with `PUT /observe/events-schema`.

```json
{
  "events": {
    "checkout.completed": {
      "properties": { "total": { "type": "number" }, "plan": { "enum": ["free", "pro"] } },
      "required": ["total"]
    }
  }
}
```

The trackers check each event against the file, and do not send a bad one. The Collector checks
again, and sends a bad event to the rejects table with the reason (`REQUIRED /total`). The
dashboard Events page shows the counts and the rejects.

## Types from the file

```bash
npx benchdog events codegen --schema benchdog.events.json --lang ts > src/events.ts
npx benchdog events codegen --schema benchdog.events.json --lang ruby > app/lib/benchdog_events.rb
npx benchdog events codegen --schema benchdog.events.json --lang python > app/benchdog_events.py
```

## Send an event

In the browser, the RUM core has `track`. In a server, use a tracker with an OTLP sender:

```ts
import { createTracker, otlpHttpSender } from '@benchdog-ts/core'

const tracker = createTracker({
  send: otlpHttpSender({
    endpoint: 'http://collector:4318',
    resource: { 'service.name': 'shop-api', 'deployment.environment.name': 'production' },
  }),
  schema,
  rules,
})
await tracker.track('checkout.completed', { total: 42 })
```

`track` gives `sent`, `rejected` (it fails the events file) or `dropped` (no consent). Ruby has
`Benchdog::Observe::Tracker`, and Python has `benchdog.observe.Tracker`.
