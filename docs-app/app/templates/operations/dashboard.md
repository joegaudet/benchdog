# Dashboard

The dashboard lists the flags of each environment, edits the gates, kills and promotes flags, and
shows the audit log. It uses only the admin API, so it works on every host.

[Try the demo](https://joegaudet.com/benchdog/demo/): the real dashboard and the real admin
API, with a store in memory in your browser. Nothing leaves the page.

## Mount it

`dashboardDir` from `@benchdog-ts/dashboard` is the folder of the built dashboard. Serve it next to
the admin API, as in the [Express](/servers/express.md) example.

## What it shows

- The flags of each environment, with their gates, rules and fallthrough.
- The kill switch, and promotion from one environment to the next.
- The approvals that wait in a protected environment (see [lifecycle](/operations/lifecycle.md)).
- The last use of each flag, and the stale flags.
- The [audit log](/operations/audit-log.md), and a check of its hash chain.
