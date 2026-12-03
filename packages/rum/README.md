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
