# benchdog (Python)

The Python core of [Benchdog](https://joegaudet.com/benchdog/), feature flags for Ember, Rails,
Django and Node. It has:

- The evaluator. It passes the shared vectors in `spec/vectors/`.
- The audit hash chain (`benchdog.audit`).
- The `FlagStore` protocol and a `MemoryStore`.
- The `Client`, which keeps a snapshot of one environment and evaluates with no I/O.
- The scheduler (`benchdog.schedule.apply_due_schedules`).
- The admin and client API as one handler with no web framework (`benchdog.admin_api`). A host
  makes a `Request`, calls the handler and sends the `Response`. `benchdog-django` and
  `benchdog-fastapi` are hosts.

For Django, use [`benchdog-django`](../benchdog-django/README.md). For FastAPI, use
[`benchdog-fastapi`](../benchdog-fastapi/README.md).

## The client

```python
from benchdog import Client, MemoryStore

client = Client(MemoryStore(), "production")
client.refresh()  # Loads the snapshot. Evaluation does no I/O.
if client.enabled("new-checkout", {"id": "user:42"}):
    ...
theme = client.value("theme", {"id": "user:42"}, "light")
```

## The admin API handler

```python
from benchdog import MemoryStore
from benchdog.admin_api import Request, create_admin_api

handler = create_admin_api(
    store=MemoryStore(),
    environments=[{"name": "development", "promotes_to": "production"}, {"name": "production"}],
    authenticate=lambda request: {"id": "alice"},
    role_for=lambda user, environment: "admin",
)
response = handler(Request("GET", "/environments", {}, {"authorization": "Bearer alice"}))
```

The HTTP contract suite (`packages/api-tests`) runs against this handler on a `wsgiref` server.
`tests/contract_server.py` is that server.

## Store contract

`benchdog.store_contract.STORE_CONTRACT` is a list of cases. Run each case against a new store
to check it.

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

`pnpm python:check` at the root runs these checks for each Python package, and then the HTTP
contract.
