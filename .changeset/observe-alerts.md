---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/dashboard': minor
---

Add alerts. The Observe config keeps alert rules (conditions: a new issue, a regressed issue,
errors, p95 latency, a p75 web vital, a harmful experiment guardrail), channels (Slack, email,
webhook with a signing key) and the signals that fire. `POST /observe/alerts/check` (cron)
sends each new signal once to the channels of the rule, and audits it as `benchdog:alerts`.
The admin API serves `GET /observe/alerts`, `PUT /observe/alerts/rules/:id`,
`PUT /observe/alerts/channels/:id` and `POST /observe/alerts/test`, and takes `sendEmail` and
`alertFetch`. Viewers see masked channel targets. The Observe stores have `alertMetric`, and the
core has `signWebhook`. The dashboard has the alerts page, the rule form with condition rows and
the channel form with a test send.
