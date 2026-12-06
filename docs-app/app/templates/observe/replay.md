# Replay

Session replay records the page with rrweb (`@rrweb/record` 2.3, an optional peer dependency).
It is a second entry of the RUM package, so it is not in the RUM budget. rrweb loads only when a
page records.

```ts
import { startReplay } from '@benchdog-ts/rum/replay'

// `null` with no replay consent, or when this page load is not in the sample.
const replay = await startReplay(rum, { unmask: payload.rules?.unmask, sampleRate: 0.1 })
```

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
