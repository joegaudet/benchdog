---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

`GET /observe/events?users=true` adds `users`: the distinct identities of each event name, or
`null` for a name with no identity. The range must then be 7 days or less. `ObserveStore` gets
`eventUsers`: a host with its own store must add it. The Events page shows a Users column.
