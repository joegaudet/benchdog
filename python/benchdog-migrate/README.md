# benchdog-migrate (Python)

The Python core of Benchdog Migrate, a part of [Benchdog](https://ember-workbench.dev/benchdog/).
Migrate moves data from an old shape to a new shape in phases, with no downtime. This package is
a port of the TypeScript core `@benchdog-ts/migrate`. It passes the shared vectors in
`spec/vectors/migrate/`.

The package is pure logic. It does not read a database and it does not write one. The caller
reads the facts and writes the result. It uses only the standard library.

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

## Development

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```
