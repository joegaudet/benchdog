# benchdog-celery

[Benchdog](https://ember-workbench.dev/benchdog/) Authz for Celery. A task carries the principal of
the request that sent it. The worker puts that principal back before the task runs. Then the
task checks with the same principal. It uses `benchdog-authz`.

## Install

```bash
pip install benchdog-celery
```

## With the signal handlers

Call `connect_signals()` in the app that sends the tasks and in the worker. It connects three
handlers:

- `before_task_publish`: `add_principal_header` adds the current principal to the task headers
  (the header `benchdog_principal`, as JSON text). It does not replace a principal that the
  headers have.
- `task_prerun`: `restore_principal` makes the principal of the headers current.
- `task_postrun`: `clear_principal` puts back the principal of before the task.

```python
from benchdog_celery import acting_as, connect_signals, require_can

connect_signals()

# In the web app, for example in a middleware:
with acting_as(principal):
    approve_invoice.delay("i1")


@app.task
def approve_invoice(id):
    require_can(authz, "approve", invoice_resource(id))  # Raises AuthzDenied.
    ...
```

## With a base task

`PrincipalTask` does the same with no signal handlers. It also works in the eager mode
(`task_always_eager`), which sends no `before_task_publish`.

```python
from benchdog_celery import PrincipalTask


@app.task(base=PrincipalTask)
def approve_invoice(id): ...
```

## In the task

- `current_principal()`: the principal of the task, or `None`.
- `require_can(authz, action, resource, context=None)`: the check. It gives the decision, or
  raises `AuthzDenied` (a `PermissionError`). `outcome.status` is 401 with no principal and 403
  when the decision does not allow. A failed check is 403 with the reason `ERROR`.

The broker carries the principal. Anyone who can send a message to the broker can send a
principal, so use a broker that only your apps can write to.

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

The tests run the handlers directly, a task in the eager mode, and a worker on the in-memory
broker.
