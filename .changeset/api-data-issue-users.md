---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

`IssueGroup` gets `users`: the distinct identities of the error records, or `null` when no record
has one. `ObserveStore` gets `issueHours`: a host with its own store must add both.
`GET /observe/issues?hours=24` adds the error records of each issue by hour, and each event of
`GET /observe/issues/:fingerprint` gets `userId`. The Issues page shows a Users column and an
"Events · 24 h" sparkline, and the issue page shows the users and the user of each event.
