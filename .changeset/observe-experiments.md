---
'@benchdog-ts/stats': minor
'@benchdog-ts/core': minor
'@benchdog-ts/client': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/observe': minor
'@benchdog-ts/dashboard': minor
---

Add experiments (Observe spec 0.4). `@benchdog-ts/stats` is new: the mSPRT with always-valid
p-values and intervals, CUPED and the sample ratio check. The core logs exposures with
`createExposureLogger`, and `createBenchdog` and `createClient` take `onEvaluation`. The Observe
config keeps experiments. The admin API serves `GET /observe/experiments`,
`PUT /observe/experiments/:key`, `GET /observe/experiments/:key/results` and
`POST /observe/experiments/check`, which stops an experiment when a guardrail is harmful. The
Observe stores have `experimentUnits`. The dashboard has the experiment form, the metric builder
and the results page.
