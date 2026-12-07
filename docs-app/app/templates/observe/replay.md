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

## The capture rules

An admin sets the capture rules on Settings → Privacy, with a reason. The audit log keeps each
change (`observe.rules`). The page has these fields:

| Field              | Default                        | What it does                                                   |
| ------------------ | ------------------------------ | -------------------------------------------------------------- |
| Console levels     | `log`, `info`, `warn`, `error` | The console calls that the replay records. None: no console.   |
| Network allow list | empty                          | URL prefixes (with `*` for one path segment) that get details. |
| Headers to record  | empty                          | The header names to record for an allowed URL.                 |
| Record bodies      | off                            | The request and response bodies of an allowed URL.             |

The page and the API refuse a header that is never recorded (`authorization`, `cookie`,
`set-cookie`, `x-api-key` and others) and a URL pattern outside the subset of
`spec/OBSERVE.md` section 5.3. Each request always has a summary (the method, the URL, the
status, the times, the sizes and the trace ids), with no headers and no body.

The SDK gets the rules in the client payload (`rules.capture`). Give them to `startReplay`:

```ts
const replay = await startReplay(rum, {
  unmask: payload.rules?.unmask,
  capture: payload.rules?.capture,
  sampleRate: 0.1,
})
```

## The Replays page

The Replays page has one row for each session, with the person, the first URL, the start, the
duration, the page loads, the signals and the device. A session with more than one page load
opens to show each page load. Filter by text (a person, a URL or a replay id), by signal (with
errors, failed requests, rage clicks or dead clicks), by time range and by minimum duration. The
filters are in the URL, so you can share a link to a filtered list.

## The replay page

The player shows the page at the aspect of the recorded viewport, with the URL at the playhead.
The timeline marks the navigations, the clicks, the failed requests, the errors and the rage and
dead clicks, and shades the time with no activity. Use the controls or the keys (with the focus
in the player): Space or K to play or pause, Left and Right for 5 s, J and L for 10 s, N for the
next signal, and ? for the list. Skip inactivity is on by default. The stage shows the mouse of
the user, with a ripple at each click. "Mouse trail" draws the path of the mouse. It is off at
first, and the browser keeps your choice.

The player and the inspector are one split view, with the same height. To change their sizes,
drag the handle between them, or focus it and use the arrow keys. The browser keeps the sizes. On
a phone, the inspector is under the player.

The inspector follows the playhead:

- **Activity**: navigations, clicks and inputs (by Harnessed selector), Switchyard state
  changes, flag checks, requests, errors and frustration signals.
- **Console**: the console of the page, with level filters and objects as trees.
- **Network**: each request, with the filters `status:`, `method:` and `domain:`, and the details
  Headers, Payload, Response, Timing and Trace. Trace shows the backend spans of the request.
- **Errors**: each error with its stack, its source maps and the code of the top frame.
- **Elements**: the DOM of the page at the playhead. "Pick an element" shows its Harnessed
  selector and why its text is shown or masked.
- **Info**: the person, the session, the browser, the release and the flags with their
  experiments.

A click on a row goes to its time. "Copy link at mm:ss" copies a link with the time and the tab
(`?t=58.2&tab=network`).

## Replays and traces

Turn on "Show trace" in the inspector to show the trace panel beside the replay. It is off at
first, and the browser keeps your choice. The panel follows the selection:

1. the trace that "Open trace" chose;
2. else the trace of the selected row of the Activity, Network or Errors tab;
3. else the newest kept trace that started before the playhead.

The panel shows the flame graph of the trace, or its waterfall, and a compact span panel. A click
on a span selects it and goes to its start. In the waterfall, the span at the playhead has a
highlight. "Open full page" opens the trace page at the span (`?span=<span id>`).

![The replay of user:1042 with the trace panel: the flame graph of POST /orders and its span](images/replay-trace.png)

A document request with no trace says why in the Network tab, for example "No trace: the server
sent no Server-Timing". Add the Server-Timing helper of your server SDK to link the page load to
the server trace.

On the trace page, "Watch the replay" opens the replay 5 s before the selected span, and each
browser span of a replay has "Watch at this span". An issue event
with a replay opens it 5 s before the error. When the trace is gone (sampling or the retention of
14 days), "Open trace" is off: it is grey, it has a crossed circle, and its tooltip says why. A link
that is on has the accent color and an underline. The rows of the replay stay for its 30 days.

## Test it

Test the capture rules of your app with the pure functions of the core and a harness:

```ts
import '@harnessed-ts/should/register'
import { ComponentHarness } from '@harnessed-ts/core'
import { captureErrors, networkAllowed } from '@benchdog-ts/core'

class CaptureHarness extends ComponentHarness {
  rules = { networkAllow: ['https://shop.example/orders'], headers: ['content-type'] }

  async allowed(url: string): Promise<boolean> {
    return networkAllowed(this.rules.networkAllow, url)
  }

  async errors(): Promise<string[]> {
    return captureErrors(this.rules)
  }
}

it('records the details of the orders API only', async () => {
  const h = new CaptureHarness({ driver: 'none' })
  await h.allowed('https://shop.example/orders/42').should.be.true()
  await h.allowed('https://shop.example/account').should.be.false()
  await h.errors().should.eql([])
})
```

## Consent and deletes

When the user takes back replay consent, the replay stops, drops the events that are not sent,
and sends one last chunk with only a stop event. The timeline ends with "Recording stopped:
consent withdrawn". A data request delete removes the replays of the person.
