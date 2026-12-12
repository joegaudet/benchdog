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

## Rollout events

The audit log keeps each step of a rollout. Each entry has the flag in `before` and `after`.

- `rollout.step`: a change moves the exposure.
- `rollout.halted`: a guard stops the rollout.
- `rollout.completed`: the rollout ends.

The exposure is the share of the actors that get the flag, from 0 to 1. A flag that is off gives 0.
An open boolean gate gives 1. Named actors and groups do not count. Use `exposure` to read it, and
`writeRolloutStep` to write a step:

```ts
import { exposure, writeRolloutStep } from '@benchdog-ts/core'

const entry = await writeRolloutStep(store, 'production', nextFlag, {
  actor: { id: 'user:42' },
  source: 'dashboard',
})
exposure(entry.before) // 0.25
exposure(entry.after) // 0.5
```

`writeRolloutStep` writes `rollout.step` when the exposure of a flag that exists changes. Else the
store writes `flag.create` or `flag.update`. An `action` that you give stays. To write
`rollout.halted` or `rollout.completed`, give the action to `store.write`:
`{ actor, source, action: 'rollout.halted' }`.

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
