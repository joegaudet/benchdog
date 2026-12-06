---
'@benchdog-ts/authz': minor
'@benchdog-ts/admin-api': minor
---

Add the Authz admin routes (`@benchdog-ts/admin-api/authz`): roles, grants, effective
permissions, explain, the authz audit chain and four-eyes approvals. `@benchdog-ts/authz` gets
`sampledDecisions` (denials with a rate limit, a sample of the allows), OpenTelemetry spans for
each check (`tracer`), and `policyWithStoreRoles`.
