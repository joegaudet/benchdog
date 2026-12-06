# Alerts

An alert rule has conditions, a window, and channels. The rule sends an alert when one of its
conditions holds.

## Conditions

| Condition           | Signal                                                 |
| ------------------- | ------------------------------------------------------ |
| A new issue         | An issue with its first error in the window            |
| An issue regressed  | A resolved issue whose error came back                 |
| Errors above        | More error records in the window than the threshold    |
| p95 latency above   | The p95 span duration (of one span name, or all spans) |
| p75 web vital above | The p75 of LCP, CLS or INP in the window               |
| A harmful guardrail | The experiment check stopped an experiment             |

## Channels

- Slack: a Slack incoming webhook URL.
- Webhook: a JSON POST with `x-benchdog-signature: sha256=<hex>`. The server makes the key.
  Check it with `verifyWebhookSignature(body, signature, key)` from `@benchdog-ts/core`.
- Email: the host gives the admin API a `sendEmail` function. Without it, the dashboard refuses
  an email channel.

The channel form has "Send a test", which sends a test alert before the save. Only an admin sees
the targets and the webhook keys; other roles see the host of the URL or the domain of the
address.

## The check

`POST /observe/alerts/check` runs from cron. It sends each new signal once to each channel of the
rule. A signal that stops firing can fire again later. Each change writes an audit entry by
`benchdog:alerts`, so the Observe audit log is the alert history.
