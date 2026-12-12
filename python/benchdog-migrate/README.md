# benchdog-migrate (Python)

The Python core of Benchdog Migrate, a part of [Benchdog](https://ember-workbench.dev/benchdog/).
Migrate moves data from an old shape to a new shape in phases, with no downtime. This package is
a port of the TypeScript core `@benchdog-ts/migrate`. It passes the shared vectors in
`spec/vectors/migrate/`.

The core is pure logic. It does not read a database and it does not write one. The caller
reads the facts and writes the result. It uses only the standard library.

`benchdog_migrate.django` is the runtime for Django. See [The Django runtime](#the-django-runtime).

The package has:

- `transition`, the phase machine, with `gate_open` and `next_phase`.
- `behaviour`, which tells the app where to write and where to read in a phase.
- `validate_plan`, the plan rules that the JSON Schema cannot state.
- `backfill_config` and `verify_policy`, the settings of a plan with their defaults.
- `next_batch`, the pace of the backfill.
- `compare_values`, the compare of the old side with the new side.
- `CAPABILITIES`, what each store can do.

Data crosses the API as plain dicts. The keys are the same camelCase keys as the JSON vectors.
`benchdog_migrate.types` has a `TypedDict` for each shape.

## The phase machine

```python
from benchdog_migrate import transition

policy = {
    "fullDiff": False,
    "shadowReads": False,
    "minSamples": 0,
    "offlineBudget": 0,
    "shadowRate": 0,
    "soakHours": 24,
}
state = {"phase": "planned", "status": "active"}
request = {
    "action": "advance",
    "to": "expanded",
    "actor": {"kind": "person", "id": "ana"},
    "facts": {"expandApplied": True},
}
transition(state, request, policy)  # {"ok": True, "phase": "expanded", "status": "active"}
```

A refusal has a code: `{"ok": False, "code": "gate_failed", "missing": ["expand_applied"]}`.
A fact that is not there closes its gate. `False` is not `0`: a gate that needs a count of zero
does not accept a boolean.

A person moves a migration forward. Automation takes only the edges in `AUTOMATION_OK` and the
edges back. The edges in `APPROVAL` need the approval of a second person.

## What the app does

```python
from benchdog_migrate import behaviour

behaviour("reads_ramping", "active", "shadow")
# {"write": "both", "authority": "old", "read": "shadow", "backfill": False}
```

The third argument is the variation of the managed flag: `old`, `shadow` or `new`. Give `None`
when the flag store gives no answer. The app then reads the old side.

## A plan

```python
from benchdog_migrate import backfill_config, validate_plan, verify_policy

codes = validate_plan(plan)  # [] when the plan breaks no rule
config = backfill_config(plan)
policy = verify_policy(plan)
```

Check the plan against `spec/schema/migrate/plan.schema.json` first. `validate_plan` gives the
codes of the rules that the plan breaks, in a fixed order.

## The backfill

```python
from benchdog_migrate import next_batch

next_batch({"batchSize": 1000}, config, {"lastBatchMs": 400})
# {"action": "run", "batchSize": 1500, "sleepMs": 100}
```

The result is `run`, `wait` or `pause`. A signal that is not there does not stop the run.

## Compare

```python
from benchdog_migrate import compare_values

compare_values(" Ana ", "ana", {"trim": True, "caseInsensitive": True})  # True
compare_values(True, 1)  # False
```

Objects compare by key, in any order. Arrays compare in order. A boolean is not a number.
The `trim` and `caseInsensitive` rules use ASCII only, so each language gives the same result.

## The Django runtime

`benchdog_migrate.django` adds the runtime for Django. Install it with the `django` extra:

```bash
pip install "benchdog-migrate[django]"
```

It needs the files that `benchdog migrate init` and `benchdog migrate compile` write: the
ledger app, the expand and contract migrations, and `benchdog/migrate/<id>.lock.json`.
The engine is PostgreSQL, MySQL or SQLite. The database throttle signals are for PostgreSQL only.

Add the app to the settings:

```python
INSTALLED_APPS = [..., "benchdog_migrate.django"]

BENCHDOG_MIGRATE = {
    "MANIFEST_DIR": BASE_DIR / "benchdog" / "migrate",  # the default
    "SERVICE": "shop-web",
    "BUILD": os.environ.get("GIT_SHA", "dev"),
    "CACHE_TTL": 5,
    "WRITER_TTL": 90,
    "HEARTBEAT": True,
    "ENVIRONMENT": "production",
    "AUTHENTICATE": "shop.benchdog.authenticate",  # for the admin API
    "ROLE_FOR": "shop.benchdog.role_for",  # for the admin API
    "ENQUEUE": "shop.benchdog.enqueue",  # for the admin API
    "ON_SHADOW": "shop.benchdog.on_shadow",
}
```

Each setting is optional. When Django starts, the app loads the manifests and adds the
dual-write hooks to the model of each plan. It also starts the heartbeat thread of the writer
rows. A setting that is a callable takes the callable or its dotted path. Set `HEARTBEAT` to `False`, or `BENCHDOG_MIGRATE_HEARTBEAT=0`, to stop the thread. Do
this in the test settings.

| Part | What it does |
| --- | --- |
| Dual write | A hook transform runs in `pre_save`. An expression transform runs in the database in `post_save`, in the transaction of the save. |
| Bulk guard | `QuerySet.update`, `bulk_create` and `bulk_update` make the rows equal again. |
| `read(id, key=, old=, new=)` | Reads the side that the phase selects. In the shadow mode it compares the two sides. |
| `mode_of(id)` | The write mode, the authority and the read mode now. |
| `backfill_runner(id).run()` | Copies the old side in key ranges, with the throttles of the plan. |
| `benchdog_migrate.celery.backfill` | The same backfill as a Celery task, when the app has Celery. |
| `verifier(id).run()` | Runs the invariants and the full diff, and records each result. |
| `control(id)` | Moves the phase: `advance`, `retreat`, `rollback`, `change`, `ramp`, `request`, `withdraw`, `approve`. |
| Read guard | Each heartbeat moves the reads back to the old side when the new side is not safe. |
| `guard` and `contracted` | The ledger guard of the contract migration, and its last step. |
| `configure(**settings)` | Changes the settings of the runtime: `signals`, `variant`, `on_shadow`, `clock`, `database` and more. |

Import each function from `benchdog_migrate.django`.

A hook is the dotted path of a callable, for example `shop.transforms.split_name`. It gets a
row as a dict and gives a dict with a value for each column that it writes.

The management command does the same work:

```bash
python manage.py benchdog_migrate plan
python manage.py benchdog_migrate status split_customer_name
python manage.py benchdog_migrate advance split_customer_name --actor ana
python manage.py benchdog_migrate backfill split_customer_name
python manage.py benchdog_migrate verify split_customer_name
python manage.py benchdog_migrate ramp split_customer_name 10
python manage.py benchdog_migrate advance split_customer_name --actor ana --approved-by ben
python manage.py benchdog_migrate events split_customer_name
```

The exit code is 0 for success, 1 for a refusal and 2 for an error.

A person moves a migration forward. The cut over and the cleanup need a second person
(`--approved-by`). Automation (`--automation`) takes only the edges that do not change what the
app reads or writes.

### The read guard

Each heartbeat runs `control(id).guard_reads()` for each migration of the process. Automation
retreats to `verifying` in two cases:

- The phase is `reads_ramping`, and the shadow mismatch rate is more than the `shadowRate` of
  the plan. The guard needs `minSamples` shadow reads first.
- The `signals` callable gives `{"observeGuard": "harm"}`, in `reads_ramping`, `cut_over` or
  `soaking`.

The shadow counters are for one visit to a phase. An entry to `verifying` or `reads_ramping`
sets them to zero.

`on_shadow` gets `(id, compared, mismatches)` after each batch of shadow reads. Use it to send
the mismatch count to Benchdog Observe. In this example, `track` is the function of your app
that sends an event:

```python
def on_shadow(id: str, compared: int, mismatches: int) -> None:
    track("migrate.shadow", migration=id, compared=compared, mismatches=mismatches)


configure(on_shadow=on_shadow)
```

### The admin API

The dashboard uses the admin API. Add its URLs:

```python
urlpatterns = [
    path("benchdog/api/migrate/", include("benchdog_migrate.django.urls")),
    path("benchdog/", include("benchdog_django.urls")),  # when the app has benchdog-django
]
```

Put the line of Migrate first. The answers match `spec/schema/migrate/admin.schema.json`.

| Request | Role | Answer |
| --- | --- | --- |
| `GET migrations` | viewer | The migrations, each with the gates of its next phase. |
| `GET migrations/<id>` | viewer | One migration: facts, jobs, checks, events and permissions. |
| `POST migrations/<id>/actions` | editor | Does an action, then gives the migration. `approve` needs the approver role. |

The body of an action is `{"action": ..., "reason": ...}`. The reason is necessary. The
actions are `advance`, `retreat` (`to`), `rollback`, `pause`, `resume`, `retry`, `ramp`
(`percent`), `request`, `withdraw`, `approve`, `verify` (`direction`) and `backfill`.
`advance` and `approve` also take `attest`.

The cut over and the cleanup need two persons. One person sends `request`. A different person
with the approver role sends `approve`. The person who asked is the actor of the event.

The API gets the user and the role from the settings of the runtime:

```python
configure(
    # The Django request. Give a mapping with an "id", or None.
    authenticate=lambda request: (
        {"id": str(request.user.pk)} if request.user.is_authenticated else None
    ),
    # "viewer", "editor", "approver", "admin" or None.
    role_for=lambda user, environment: "editor",
    environment="production",
    # Starts the backfill on the job system of the app.
    enqueue=backfill.delay,  # from benchdog_migrate.celery
)
```

With no `authenticate` the API answers 401. With no `role_for` it answers 403. With no
`enqueue` the `backfill` action answers 422.

An error is `application/problem+json` with a `code`:

| Status | Code | When |
| --- | --- | --- |
| 401 | `UNAUTHENTICATED` | No user. |
| 403 | `FORBIDDEN` | The role is too low. |
| 404 | `NOT_FOUND` | No route, or no migration. |
| 409 | `REFUSED` | The phase machine refused. `refusal` has its code, `missing` the closed gates. |
| 422 | `INVALID` | The body or a value is not correct. |

The view does not use the CSRF token of Django. A write must have an `Authorization` header
or an `X-Benchdog-Source` header. A write with no such header gets 401. The dashboard sends
`X-Benchdog-Source`.

### Sync triggers

A plan with `sync: { mode: trigger }` or `sync: { triggerNet: true }` gets sync triggers. The
expand migration makes them. The contract migration removes them. The manifest has their SQL
in `triggers`.

The triggers keep the two sides equal for each write, also for raw SQL and for a write of a
process that does not have this package. They do not read the phase.

| Plan | Who does the dual write |
| --- | --- |
| `mode: trigger` | The triggers. The app does no dual write, and the bulk guard does nothing. |
| `mode: app`, `triggerNet: true` | The app, as with no triggers. The triggers get each other write. |

A rollback runs the `drop` statements of the manifest: the app uses only the old side, and
the triggers must not write it. MySQL commits at a `DROP TRIGGER` statement.

After a save in the trigger mode, the record in memory does not have the value of the
trigger. Call `refresh_from_db()` to read it.

The reverse full diff runs after the cut over. A row passes when the old side is the reverse
transform of the new side. A row also passes when it is as the forward transform left it: no
write changed the row after the cut over.

A trigger of SQLite runs after the write. An insert that gives only the new side fails there
when an old column is `NOT NULL`.

### Deploy phases

An expand migration runs before the new code is live. A contract migration runs after it.
Use `benchdog_deploy` in place of `migrate` in the deploy:

```bash
python manage.py benchdog_deploy --phase pre   # before the new code is live
python manage.py benchdog_deploy --phase post  # after the new code is live
```

The pre phase stops each app before its first post-deploy migration. The post phase applies
each migration. A migration is post-deploy when its header comment contains `(post-deploy)`.
The compiler writes this comment in each contract migration. To mark a migration of your own,
add the line `# benchdog:phase post` to its file.

### The Celery task

```python
from benchdog_migrate.celery import backfill

backfill.delay("split_customer_name")
```

Each run has a budget of 50 seconds. A run that did not end puts the next run in the queue.
The name of the task is `benchdog_migrate.backfill`. Use `task_routes` to give it a queue.

### Limits of this version

- A process that does not have this package is not in the writer rows. Deploy the package
  before the plan.
- The bulk guard reads the keys of the queryset before `update`. Do not use it for a very
  large queryset in a dual-write phase.
- `bulk_create` must give the primary keys in a dual-write phase. Do not use
  `ignore_conflicts` there.
- Raw SQL does not run the hooks or the guard. Do not write the columns of a plan with raw
  SQL, unless the plan has sync triggers.
- The full diff of an expression transform is exact: the compare rules of the plan apply to
  hook transforms and to shadow reads.

## Development

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

The runtime tests need PostgreSQL. Without the variable, pytest skips them:

```bash
BENCHDOG_TEST_POSTGRES_URL=postgresql://... uv run pytest
```

The engine tests run the sync triggers on PostgreSQL, SQLite and MySQL. SQLite needs no server.
The MySQL tests need `BENCHDOG_TEST_MYSQL_URL=mysql://...` and the `mysqlclient` package.
`tests/fixtures/compile` has the files that `benchdog migrate compile` wrote for the SQLite and
MySQL plans. Do not edit them. Run the compiler again with the `plan.yaml` of each directory.
