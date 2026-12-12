---
'@benchdog-ts/core': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

`GET /observe/subjects/:subject` writes an `observe.subject.export` entry to the Observe audit log,
with the optional `reason`. `GET /observe/config/audit` gives the `observe.subject.*` entries to
the admin role only: a viewer and an editor no longer get the deletion entries. The Data requests
page lists each export and deletion, and the export form gets a Reason field.
