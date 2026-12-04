# Replay

Session replay records the page with rrweb (`@rrweb/record` 2.3, an optional peer dependency).
It is a second entry of the RUM package, so it is not in the RUM budget. rrweb loads only when a
page records.

```ts
import { startReplay } from '@benchdog-ts/rum/replay'

// `null` with no replay consent, or when this session is not in the sample.
const replay = await startReplay(rum, {
  unmask: payload.rules?.unmask,
  capture: payload.rules?.capture,
  sampleRate: 0.1,
})
```

## What a replay records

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

## Masks

Replay masks all text and all input values. You show the text of an element in one of two ways:

- Add a selector to the replay unmask list (Settings → Privacy). A selector is one compound
  selector: a tag, `#id`, `.class`, `[attr]` or `[attr="value"]`. Harnessed selectors such as
  `[data-test-price]` fit.
- Add `data-benchdog-unmask` to the element.

`data-benchdog-mask` masks a part of an unmasked element again. Password and card fields always
stay masked. The rule is in `spec/OBSERVE.md` section 5, and rrweb calls the same function of
the core for each text node and input value.

## Watch a replay

The Replays page lists the replays of the last 7 days. An issue event and a trace with a replay
link to it ("Watch the replay"). The spans of a page that records have `benchdog.replay`, so the
Collector keeps their traces.

When the user takes back replay consent, the replay stops and drops the events that are not
sent. A data request delete removes the replays of the person.
