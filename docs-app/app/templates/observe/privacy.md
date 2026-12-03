# Privacy

Benchdog applies consent and redaction before data leaves the browser or the server. The rules
live in Benchdog, with an audit entry for each change, and go to the SDKs in the client payload.

## Consent

`createConsent` from `@benchdog-ts/client` is the headless consent service. A banner or a
dialog calls `choose`.

```ts
import { createConsent } from '@benchdog-ts/client'

const consent = createConsent({ mode: payload.rules?.consent?.mode ?? 'opt-in' })
if (!consent.hasChoice()) showBanner()
await consent.choose({ analytics: true, replay: false, marketing: false })
```

- `opt-in` (GDPR, UK GDPR): nothing goes out until the user agrees. `opt-out` (CCPA, CPRA):
  analytics goes out until the user refuses. Global Privacy Control always refuses marketing.
- Before analytics consent, page views, vitals and errors go out with no ids (the cookieless
  mode). Spans and events do not go out. Replay needs its own consent.
- `choose` sends the choice to the consent log, and updates Google Consent Mode v2 when the
  page has `gtag`.
- The Ember addon has a consent banner and a preferences dialog (`@benchdog-ts/ember/consent`).
  React and Vue have `useConsent`, and Svelte has `consentState`.

## Redaction rules

Settings → Privacy edits the rules as rows. Each rule has a matcher and an action:

| Matcher   | Matches                                                                     |
| --------- | --------------------------------------------------------------------------- |
| `keys`    | Attribute keys, for example `password`, `authorization`                     |
| `detect`  | Value detectors: `email`, `card`, `phone`, `jwt`, `api_key`, `ipv4`, `ipv6` |
| `pattern` | A custom pattern in the portable subset (no `.`, no anchors)                |

| Action | Result                                                                          |
| ------ | ------------------------------------------------------------------------------- |
| `drop` | The attribute goes away                                                         |
| `mask` | The match becomes `[REDACTED]`                                                  |
| `hash` | The match becomes a salted HMAC, so joins still work. The server makes the salt |

The same rules run in the TypeScript, Ruby and Python SDKs and in the Collector, and the shared
vectors in `spec/vectors/observe/` check each one.

## Data requests

Settings → Data requests exports or deletes all that Observe keeps about one person: the events,
the logs, the spans, the replays, the consent choices and the aliases. An alias links an
anonymous id to the actor after `consent.identify()`. A delete needs the admin role and a reason,
and writes an audit entry.
