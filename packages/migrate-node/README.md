# @benchdog-ts/migrate-node

The Node runtime of Benchdog Migrate. Migrate moves a field or a table to a new form while the
app runs. This package runs a compiled plan in a Node app: it has the ledger, the phase control,
the backfill, the checks, the read path and the admin API.

It runs on PostgreSQL, MySQL and SQLite. The pure logic is in `@benchdog-ts/migrate`. The Ruby
gem `benchdog-migrate` has the same runtime for Rails, and the two runtimes can use one ledger:
the hash chain of the events has the same bytes.

The runtime needs the files that `benchdog migrate init` and `benchdog migrate compile` write:
the ledger migration, the expand and contract migrations, and `benchdog/migrate/<id>.lock.json`.

```ts
import pg from 'pg'
import { Runtime, pgExecutor } from '@benchdog-ts/migrate-node'

const runtime = new Runtime({
  executor: pgExecutor(new pg.Pool({ connectionString: process.env.DATABASE_URL })),
  manifestDir: 'benchdog/migrate',
  service: 'api',
  build: process.env.GIT_SHA,
})
runtime.loadManifests()
runtime.startHeartbeat()
```

## Executors

An executor is the database of the app in a small form. The drivers are optional: install the
one that the app uses.

| Function                                         | Database                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| `pgExecutor(poolOrClient)`                       | node-postgres (`pg`). Give it a Pool in a server.                           |
| `mysqlExecutor(poolOrConnection)`                | `mysql2/promise`.                                                           |
| `sqliteExecutor(db)`                             | better-sqlite3, or `DatabaseSync` of `node:sqlite`.                         |
| `kyselyExecutor(db, { CompiledQuery, dialect })` | A Kysely database or transaction.                                           |
| `prismaExecutor(prisma, { dialect })`            | A Prisma client, or the client of an interactive transaction.               |
| `drizzleExecutor(db, { sql, dialect })`          | A Drizzle database or transaction. `sql` is the `sql` tag of `drizzle-orm`. |

The adapters for Kysely, Prisma and Drizzle send raw SQL through the query builder, so a
statement runs on the connection of the transaction that you give.

## Dual write

**Use trigger sync (`sync: { mode: trigger }` in the plan).** It is the recommended mode for
Node. The expand migration makes the triggers, and the triggers keep the two sides equal for
each write. The app needs no code for the dual write.

Node has no one ORM callback for each write. With app sync (`sync: { mode: app }`), call
`dualWrite` next to each write of the source or target columns, in the transaction of that write:

```ts
await executor.transaction(async tx => {
  await tx.query('UPDATE customers SET name = $1 WHERE id = $2', [name, id])
  await runtime.dualWrite(tx, 'split_customer_name', id)
})
```

- `dualWrite` takes one key or a list of keys. It makes the side without the authority equal to
  the side with the authority. In a phase that writes one side, it does nothing.
- A hook transform is a function of the app. Add it with `runtime.hook(name, fn)`, where `name`
  is the `forwardHook` or the `reverseHook` of the plan.
- Call `runtime.declareDualWrite(id)` in each build that has the `dualWrite` calls. The gate
  `writers_ready` counts a process only after this. A write that has no `dualWrite` call makes
  the two sides different, and the verify phase finds it.

## Reads

```ts
const name = await runtime.read('split_customer_name', {
  key: customer.id,
  old: () => customer.name,
  new: () => `${customer.first_name} ${customer.last_name}`,
})
```

The phase selects the side. In the shadow mode the app gets the old value, and the runtime
compares it with the new value. In the `reads_ramping` phase, the percent of the ramp selects
the keys that read the new side. The bucket of a key is CRC-32 of `<id>:<key>`, modulo 100, as
in the Ruby runtime: one user gets the same side in each service. `config.onShadow` gets the
counts of each batch of shadow reads.

## Control, backfill and checks

| Call                                      | What it does                                                                                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runtime.control(id)`                     | Moves the phase: `register`, `advance`, `retreat`, `rollback`, `change`, `ramp`, `request`, `withdraw`, `approve`. A refused action throws `Refused`. |
| `runtime.backfillRunner(id).run()`        | Copies the old side in key ranges, with the throttles of the plan.                                                                                    |
| `backfillProcessor(runtime, { enqueue })` | The same backfill as a BullMQ processor. The data of a job is `{ id }`.                                                                               |
| `runBackfill(runtime, id)`                | The backfill in this process, for an app with no queue.                                                                                               |
| `runtime.verifier(id).run()`              | Runs the invariants and the full diff, and records each result.                                                                                       |
| `runtime.mode(id)`                        | The write mode, the authority and the read mode now.                                                                                                  |
| `runtime.tick()`                          | One step of the automation. Run it from a cron or from the queue worker.                                                                              |

`tick` sends the heartbeat, runs the guard of the reads and takes each edge that automation can
take. A contract migration in plain SQL cannot write a ledger event. When the phase is
`cleanup_merged` and the source columns are not in the table, `tick` moves the migration to
`contracted`. The command `benchdog-migrate tick` does the same from a cron, but it adds no
writer row: only a process of the app is a writer (`runtime.tick({ writer: false })`).

The gate `cleanup_deployed` needs to know that the live code does not read the old columns.
Call `runtime.declareCleanup(id)` in the cleanup build, or give `--cleanup-deployed` to the
command line.

```ts
import { Queue, Worker } from 'bullmq'
import { backfillProcessor } from '@benchdog-ts/migrate-node'

const queue = new Queue('benchdog_migrate', { connection })
new Worker(
  'benchdog_migrate',
  backfillProcessor(runtime, { enqueue: id => queue.add('backfill', { id }) }),
  { connection },
)
```

The throttle signals of the database (replication lag, lock waits and load) are for PostgreSQL
only. Give more signals with `config.signals`, for example the Observe guard.

## Command line

```bash
DATABASE_URL=postgres://... npx benchdog-migrate plan
npx benchdog-migrate status split_customer_name
npx benchdog-migrate advance split_customer_name --actor ana
npx benchdog-migrate backfill split_customer_name
npx benchdog-migrate verify split_customer_name
npx benchdog-migrate ramp split_customer_name 10
npx benchdog-migrate advance split_customer_name --actor ana --approved-by ben
npx benchdog-migrate events split_customer_name
npx benchdog-migrate tick
```

A person moves a migration forward. The cut over and the cleanup need a second person
(`--approved-by`). Automation (`--automation`) takes only the edges that do not change what the
app reads or writes. The exit code is 1 for a refused action and 2 for an error.

The command reads the manifests from `benchdog/migrate` (`--dir`). When the file
`benchdog/migrate/runtime.js` or `runtime.mjs` is there (or `--config FILE`), its default export
gets the runtime. Add the hook functions there:

```js
export default runtime => {
  runtime.hook('Customers::SplitName', splitName)
  runtime.declareDualWrite('split_customer_name')
}
```

### Deploy phases and plain SQL migrations

An app that has no migrator can use the SQL runner. A file is `<version>_<name>.sql` in
`db/migrations`. The line `--> statement-breakpoint` is between two statements.

```bash
npx benchdog-migrate migrate pre    # before the new code is live
npx benchdog-migrate migrate post   # after the new code is live
```

A file is post-deploy when its leading comments have `benchdog:phase post`. The contract
migration of a plan has this comment, and it starts with the ledger guard: it fails when the
phase is not `cleanup_merged`. The runner keeps the versions that ran in the table
`benchdog_sql_migrations`. `runSqlMigrations(executor, dir, { phase })` does the same from code.

## Admin API

`adminApi` gives one function from a request to an answer. Mount it at `<benchdog>/api/migrate`
with the framework of the app. The dashboard uses it.

```ts
import { adminApi } from '@benchdog-ts/migrate-node'

const handle = adminApi({
  runtime,
  authenticate: request => sessionUser(request.headers),
  roleFor: (user, environment) => roles.get(user.id),
  environment: 'production',
  enqueue: id => queue.add('backfill', { id }),
})

app.use('/benchdog/api/migrate', async (req, res) => {
  const answer = await handle({
    method: req.method,
    path: req.path,
    headers: req.headers,
    body: req.body,
  })
  res.status(answer.status).set(answer.headers).send(JSON.stringify(answer.body))
})
```

| Request                        | Role     | Result                                         |
| ------------------------------ | -------- | ---------------------------------------------- |
| `GET /migrations`              | viewer   | The migrations, with phase, status and percent |
| `GET /migrations/:id`          | viewer   | Gates, checks, jobs, events                    |
| `POST /migrations/:id/actions` | editor   | Runs one action                                |
| The action `approve`           | approver | Approves the request of a different person     |

A refused action gives status 409 with the code `REFUSED`, the refusal code and the gates that
are missing. The answers match `spec/schema/migrate/admin.schema.json`.

## Limits of this version

- A process that does not have this package is not in the writer rows. Deploy the package
  before the plan.
- The full diff of an expression transform is exact: the compare rules of the plan apply to
  hook transforms and to shadow reads.
- A time of the ledger has milliseconds from the clock of the process.
- The tests run on SQLite and PostgreSQL. No test of this package ran on MySQL yet.

## Tests

```bash
pnpm exec vitest run packages/migrate-node
BENCHDOG_TEST_POSTGRES_URL=postgresql://... pnpm exec vitest run packages/migrate-node
```

## Licence

MIT.
