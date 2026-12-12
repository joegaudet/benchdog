---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/dashboard': minor
---

Approval history. `Approval` gets an optional `decidedAt`, and a decision sets it.
`GET /environments/:env/approvals` takes `state` (`pending`, `applied`, `rejected` or `decided`).
A decided state gives the newest 200 decisions first. Any other value gives 422. The dashboard
Approvals page gets the Approved and Rejected chips. A host with its own `ApprovalStore` must keep
`decidedAt`.
