# RUM

`@benchdog-ts/rum` is the browser core. It is 15 kB gzip or less (a test checks the bundle) and
does not use the OTel JS SDK.

```ts
import { createRum } from '@benchdog-ts/rum'

const rum = createRum({
  endpoint: 'https://otel.shop.example',
  service: 'shop-web',
  environment: 'production',
  release: '1.4.2',
  consent,
  rules: payload.rules,
  propagate: ['https://api.shop.example'],
})
```

## What it records

- Page views, and the web vitals LCP, CLS and INP (sent when the page hides).
- Errors, with the fingerprint, the stack, the last 30 breadcrumbs and the release.
- An interaction span for each click or submit. Its name is the Harnessed selector of the
  element (`click [data-test-save]` or `click [data-testid="save"]`), never its text. Do not put
  the id of a record in a test id, because the name of a span must have few values.
- Fetch and XHR spans, children of the interaction. `traceparent` goes to the page origin and
  to the `propagate` origins only, so the backend span is a child of the click.
- Typed events with `rum.track(name, properties)`.

The Collector must allow the page origin: `benchdog collector-config --cors https://shop.example`.

## Router spans and flag checks

| Front end | Call                                                   |
| --------- | ------------------------------------------------------ |
| Ember     | `instrumentRum(owner, rum)` in an instance initializer |
| React     | `useRumRoute(rum, pathname)`                           |
| Vue       | `instrumentRouter(router, rum)`                        |
| Svelte    | `routeSpans(rum, pathStore)`                           |

Each one makes a route span for each transition. In Ember, each flag check of the `benchdog`
service also goes on the active span. `rum.watchMachine(name, interpreter)` adds a breadcrumb for
each state change of a Switchyard machine.
