# Lifecycle

A flag has a lifecycle. A schedule turns the flag on. A second person approves a change. At the end,
you remove the flag from the code.

## Schedules

A flag can have a `schedule`: steps with a time (`at`) and the parts to set. The evaluator applies
each due step when it reads the flag. Thus a step starts on time with no worker.

```json
{
  "key": "new-checkout",
  "schedule": [
    { "at": "2027-01-04T09:00:00Z", "set": { "gates": { "percentageOfActors": 10 } } },
    { "at": "2027-01-11T09:00:00Z", "set": { "gates": { "percentageOfActors": 50 } } }
  ]
}
```

A worker writes the due steps into the store, with a `schedule.apply` entry in the audit log. In
a long-running Node process, use `startScheduler`:

```ts
import { startScheduler } from '@benchdog-ts/core'

const stop = startScheduler({ store, environments: ['staging', 'production'] })
```

On a serverless host, set `cronSecret` on the admin API. Then call `POST /cron/schedules` from a
cron job with `Authorization: Bearer <secret>`.

## Approvals

In a protected environment, a change waits for a second person. The API answers `202`, and a
user with the `approver` role approves or rejects the change. The kill switch never waits.

```ts
benchdog({
  store,
  environments: [
    { name: 'staging', promotesTo: 'production' },
    { name: 'production', protected: true },
  ],
  approvals: myApprovalStore, // default: MemoryApprovalStore
  authenticate,
  roleFor,
})
```

## Prerequisites

A flag can need another flag: `prerequisites: [{ flag: 'new-checkout', variation: 'on' }]`. The
API refuses a prerequisite on a flag or a variation that does not exist.

## Stale flags

The client counts evaluations in memory and writes them to a usage store at an interval. Give the
same usage store to the admin API. `GET /environments/:env/usage` and the dashboard show the last
use and mark the stale flags.

```ts
import { MemoryUsageStore } from '@benchdog-ts/core'

const usage = new MemoryUsageStore()
const flagsClient = createBenchdog({
  store,
  environment: 'production',
  flags,
  usage: { store: usage },
})
benchdog({ store, environments, authenticate, roleFor, usage, staleDays: 30 })
```

A flag is stale when it gives every actor the same value and did not change for `staleDays`. A flag
is also stale when no one evaluated it for `staleDays`. Call `flushUsage()` before the process
stops.

## The CLI

`benchdog refs` finds each flag key in your code. With `--check`, it fails when your code does not
use a flag.

```bash
npx benchdog refs --flags flags.json --dir . --check
```
