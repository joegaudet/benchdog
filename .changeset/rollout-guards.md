---
'@benchdog-ts/core': minor
'@benchdog-ts/admin-api': minor
'@benchdog-ts/kysely': minor
'@benchdog-ts/dashboard': minor
---

Add guarded rollouts. `MemoryMetricStore` and `KyselyMetricStore` keep metric samples and guards.
The admin API adds `POST /metrics`, the guard routes and `POST /cron/rollouts`. A guard halts a
rollout or rolls it back one step. The cron route writes `rollout.completed` after 24 hours at
100% with no halt. The dashboard adds the Health page.
