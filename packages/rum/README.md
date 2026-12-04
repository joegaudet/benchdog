# @benchdog-ts/rum

The browser core of Benchdog Observe: page views, errors, web vitals (LCP, CLS, INP), fetch and
XHR spans, interaction spans, breadcrumbs and typed events. It sends OTLP/HTTP JSON to the OTel
Collector, and it uses no OTel SDK. With its dependencies it is about 7 kB gzip (the budget is
15 kB, and a test checks it).

```ts
import { createConsent } from '@benchdog-ts/client'
import { createRum } from '@benchdog-ts/rum'

const consent = createConsent({ mode: 'opt-in', version: '2026-12' })
const rum = createRum({
  endpoint: 'https://otel.shop.example',
  service: 'shop-web',
  environment: 'production',
  release: '1.4.0',
  consent,
  propagate: ['https://api.shop.example'],
})

await rum.track('checkout.completed', { total: 42 })
```

- A click or a submit starts an `interaction` span. Its name is the Harnessed selector of the
  element (`click [data-test-save]`), else its tag and `aria-label`. The text is not used, because
  it can hold personal data.
- Fetches and XHRs in the next second are children of the interaction. `traceparent` goes to the
  page origin and to the origins in `propagate` only.
- Errors carry the fingerprint (`spec/OBSERVE.md` section 6), the stack and the last 30
  breadcrumbs. The core redacts the message with the Observe rules.
- Before consent (the cookieless mode), page views, vitals and errors go out with no ids, and
  spans and events do not go out.
- The Collector must allow the page origin (CORS): `benchdog collector-config --cors
https://shop.example`.

## Session replay

Replay is a second entry, `@benchdog-ts/rum/replay`, with `@rrweb/record` 2.3 as an optional
peer dependency. Install it with `npm install @rrweb/record` (the old `rrweb` package is
deprecated). It is not in the 15 kB budget: it loads only when a page records.

```ts
import { startReplay } from '@benchdog-ts/rum/replay'

// `null` with no replay consent, or when this session is not in the sample.
const replay = await startReplay(rum, {
  unmask: payload.rules?.unmask,
  capture: payload.rules?.capture,
  sampleRate: 0.1,
})
```

- Replay masks all text and all input values. An element in the `unmask` list (Harnessed
  selectors, `spec/OBSERVE.md` section 5), or with `data-benchdog-unmask`, shows its text.
  `data-benchdog-mask` masks a part of it again. Passwords and card fields always stay masked.
- The chunks go out through the RUM core as `benchdog.replay` log records. The Collector writes
  them to `bd_replays` (30 days).
- The spans and errors of the page carry `benchdog.replay.id`, so the Collector keeps their
  traces, and the dashboard links an issue or a trace to its replay.
- When the user takes back replay consent, the replay stops, drops the events that are not
  sent, and sends one last chunk with only a stop event.

- The sample is for each session: `bucket(session.id)` against `sampleRate` (`spec/OBSERVE.md`
  section 5.3). Each page load of a sampled session records, with its page load number.
  `sampleBy: 'page'` keeps the old sample for each page load.
- The replay also records the console (`@rrweb/rrweb-plugin-console-record` 2.3, an optional peer
  dependency), a summary of each request with its trace ids, the navigations, the Switchyard
  state changes, the flag checks, the errors, the rage, dead and error clicks, and the
  visibility of the tab, as Benchdog events in the chunks (`spec/OBSERVE.md` section 8.2).
- The capture rules (`rules.capture`) limit this. The console records `log`, `info`, `warn` and
  `error` by default (`console: []` records none). Request headers and bodies are recorded only
  for a URL on `networkAllow`, and some headers (`authorization`, `cookie` and others) are never
  recorded. The redaction rules run on each console argument, URL, header and body before the
  chunk leaves the page.
