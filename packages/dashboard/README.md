# @benchdog-ts/dashboard

The [Benchdog](https://ember-workbench.dev/benchdog/) control dashboard, built as static files. Every
Benchdog host serves these files at its mount path, next to the admin API:

```ts
import express from 'express'
import { dashboardDir } from '@benchdog-ts/dashboard'
import { benchdog } from '@benchdog-ts/express'

app.use('/benchdog/api', benchdog({ store, environments, authenticate, roleFor }))
app.use('/benchdog', express.static(dashboardDir))
```

The dashboard calls the API at `api/` next to its page. To use another path, set the
`benchdog-api` meta tag in `index.html`. It uses hash routes, so the host needs no route for each
page.

It shows the flags of each environment, edits the Flipper gates, kills and promotes flags, and
shows the audit log with a check of the hash chain. Each change needs a reason, and the role
in each environment decides what a user can do. The source is `apps/dashboard`.
