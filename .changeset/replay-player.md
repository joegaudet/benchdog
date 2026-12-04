---
'@benchdog-ts/dashboard': minor
'@benchdog-ts/admin-api': patch
---

The replay page has a new player (Replay Inspector, WI-5): a stage that fits the card at the
aspect of the recorded viewport, with the URL bar; a timeline with markers for navigations,
clicks, failed requests, errors and frustration signals, and shades for no activity, a hidden
tab and missing data; the controls (back and forward 5 s, play, next signal, the time, speeds
from 0.5× to 8×, skip inactivity, the keys and full screen); the keys of the player; and the
facts of the replay with the page loads of its session. The page takes `t`, `tab`, `row` and
`at` in its URL, and "Watch the replay" opens it 5 s before the error or the trace.
`GET /observe/replays/:id` also gives `gaps`, the time spans with no data.
