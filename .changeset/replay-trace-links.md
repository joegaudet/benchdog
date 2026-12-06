---
'@benchdog-ts/dashboard': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
---

The replay and the trace viewer link to each other at the span (Replay Inspector, WI-11). Each
inspector row with a trace id (a request in Network and Activity, a click or submit in Activity,
an error in Errors) has "Open trace", which opens the trace page with `?span=`; the trace page
selects, scrolls to and outlines that span. "Open trace" is off, with the reason in its tooltip,
when the backend did not keep the trace. On the trace page, "Watch the replay" opens the replay
5 s before the selected span (else the root span) with its row selected, and each browser span
of a replay has "Watch at this span". The stores have `replayTraces`, and the API serves
`GET /observe/replays/:id/traces`, the kept traces of a replay.
