# Experiments

An experiment is a variant flag, a primary metric, guardrail metrics and a minimum effect.

## Log the exposures

Each flag check is an exposure. Give the client an exposure logger:

```ts
import { createBenchdog, createExposureLogger } from '@benchdog-ts/core'

const expose = createExposureLogger({ tracker, identity: () => consent.identity() })
const flags = createBenchdog({ store, environment: 'production', onEvaluation: expose })
```

The logger sends one `feature_flag.evaluation` event for each flag and actor. In Ruby and Python,
give the client `on_evaluation:`.

## Create the experiment

Experiments → New experiment. The metric builder has one row for each metric: an event, an
aggregate (conversion, count, or the sum of a property), a window in days and the good
direction. The first row is the primary metric, and the other rows are guardrails.

## The statistics

- The test is the mSPRT, with always-valid p-values and intervals. You can look at the results
  at any time; a look does not raise the false-positive rate.
- CUPED uses the same metric in the days before the exposure, so the intervals are smaller.
- A sample-ratio check compares the exposures with the planned split. A mismatch shows an alert:
  do not trust those results.
- `@benchdog-ts/stats` has the functions, and `spec/vectors/stats/` checks them.

## Guardrails stop the flag

`POST /observe/experiments/check` (cron) stops an experiment when a guardrail is harmful. The
stop sets the fallthrough of the flag to the control. It is a write by the system actor
`benchdog:experiments`, with an audit entry, and it goes through approvals in a protected
environment.
