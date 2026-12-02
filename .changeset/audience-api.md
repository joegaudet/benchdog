---
'@benchdog-ts/admin-api': minor
---

An `audience` option for the admin API, with three new routes for the dashboard. `GET /audience` lists the known groups (with the flags that use each one) and the actor types. `GET /actors` finds actors by text or by exact ids, through the `lookupActors` function of the host. `GET /flags/<key>/check` says if a flag is on for one actor, and why. Flag evaluation does not change.
