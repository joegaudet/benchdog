# Guarded rollouts

A guard watches a metric of a flag while the flag rolls out. It compares each variation with the
control. When a variation is too far above the control, the guard halts the rollout. When the flag
holds at 100% for 24 hours with no halt, Benchdog writes `rollout.completed`.

## Configure the metric store

Give `createAdminApi` a metric store and a cron secret. Use `MemoryMetricStore` in tests. Use
`KyselyMetricStore` on PostgreSQL, for example Neon on Vercel.

```ts
import { KyselyMetricStore, metricMigrations } from '@benchdog-ts/kysely'

// Run metricMigrations with benchdogMigrations, on a direct connection.
const api = createAdminApi({
  store,
  metrics: new KyselyMetricStore(db),
  cronSecret: process.env.BENCHDOG_CRON_SECRET,
  // ...
})
```

## Send metrics

Send counters and timings for each variation to `POST /metrics`. The user must have a role in the
environment. A sample has no content: only a flag, a variation, a metric name, a count and a sum.
Send this body:

```json
{
  "environment": "production",
  "samples": [
    {
      "flag": "tracker.story-stick",
      "variation": "on",
      "metric": "client.errors",
      "count": 200,
      "sum": 3
    },
    {
      "flag": "tracker.story-stick",
      "variation": "on",
      "metric": "stick.render.ms",
      "count": 50,
      "sum": 6100
    }
  ]
}
```

- For a counter, `count` is the number of units, for example sessions. `sum` is the number of
  events, for example errors.
- For a timing, `count` is the number of timings. `sum` is their total in milliseconds.
- The guard compares the mean, `sum / count`.

The flag and the variation must exist. One request has 500 samples or fewer. The server sets the
time of each sample.

## Add a guard

Send this body to `PUT /environments/production/guards/errors`:

```json
{
  "id": "errors",
  "flag": "tracker.story-stick",
  "metric": "client.errors",
  "control": "off",
  "maxIncrease": 0.2,
  "minCount": 100,
  "windowMinutes": 60,
  "action": "halt"
}
```

- `maxIncrease`: the limit above the control. `0.2` is 20%.
- `minCount`: the guard waits until the control and the variation each have this count.
- `windowMinutes`: the guard reads the samples of this time. It never reads samples from before the
  last step.
- `action`: `halt` or `rollback`.

An editor can add and delete guards. A viewer can read them.

## Halt and roll back

Call `POST /cron/rollouts` from a cron job, for example each minute, with
`Authorization: Bearer <secret>`. For each guard with a breach, it does one of these:

- `halt`: it removes the rollout gates and serves the control. Named actors, groups and rules still
  get the flag. The flag stays on, so this is not a kill.
- `rollback`: it sets the flag as it was before the last step up. With no earlier step, it halts.

The entry is `rollout.halted`, with the actor `benchdog:guards`. A halt does not wait for an
approval, as the kill switch does not. The control must be the off variation of the flag, so a
halt sets the exposure to 0.

## Complete a rollout

The same cron route writes `rollout.completed` when a flag holds at 100% for 24 hours with no
halt. The hold starts again each time the flag comes back to 100%. Benchdog writes the entry once
for each hold. An audit sink sends it on, for example to Kiln, which moves the issues to Live.

## The Health page

The dashboard shows each guard on the Health page. The page shows the mean of each variation and
of the control, and the state of the guard: OK, Waiting or Breach.
