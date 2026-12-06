# FastAPI

The `benchdog-fastapi` package keeps the flags in your database with SQLAlchemy. It serves the
admin API and the dashboard, and it gives a flag client to each request. It needs Python 3.11 and
SQLAlchemy 2.0 or later. The host passes the same HTTP contract as the Node hosts.

## Install

```bash
pip install "benchdog-fastapi[sqlalchemy]"
```

The tables are on `benchdog_fastapi.models.metadata`. Make them with
`metadata.create_all(engine)`, or add `metadata` to the target metadata of Alembic. The package
also has an Alembic script, `benchdog_fastapi/migrations/alembic_benchdog_tables.py`. The tables
are the same as the tables of the [Django](/servers/django.md) app.

## Settings

```python
from sqlalchemy import create_engine

from benchdog_fastapi.flags import Benchdog

benchdog = Benchdog(
    engine=create_engine(os.environ["DATABASE_URL"]),
    environments=[
        {"name": "development", "promotes_to": "production"},
        {"name": "production", "protected": True},
    ],
    environment="production",
    authenticate=authenticate,
    role_for=role_for,
    actor_for=actor_for,
    groups=GROUPS,
    cron_secret=os.environ["BENCHDOG_CRON_SECRET"],
)
```

The options are the options of the [Express](/servers/express.md) host, in snake case.
`environments`, `authenticate` and `role_for` are necessary. `environment` is the environment of
the flag client on each request. The default is the first one. A protected environment needs an
approval for a change. `store` replaces the SQLAlchemy store, for example with a `MemoryStore`
in tests.

```python
# myapp/flags.py
def authenticate(request):
    user = request.session.get("user")
    return {"id": str(user["id"]), "name": user["name"]} if user else None


def role_for(user, environment):
    return "admin"


def actor_for(request, user):
    return {"id": f"user:{user['id']}"} if user else None
```

`authenticate` can be `async`. The store uses a blocking `Engine`, so the routes call it in a
thread. The package includes the dashboard. To serve another build, set `dashboard_dir` to its
folder.

## URLs

```python
app.include_router(benchdog.router, prefix="/benchdog")
```

The dashboard is at `benchdog/`, and the admin API is at `benchdog/api/`. A write without an
`Authorization` or an `X-Benchdog-Source` header is not signed in. A form on another site cannot
send these headers.

## Flags in a route

```python
from typing import Annotated

from fastapi import Depends

from benchdog_fastapi.flags import Flags


@app.get("/checkout")
def checkout(flags: Annotated[Flags, Depends(benchdog.flags)]):
    if flags.enabled("new-checkout"):
        ...
    theme = flags.value("theme", "light")
```

Evaluation does no I/O. Each request reads the store version, and the client loads the flags
again only when the version changes.

## Flags in a template

Install `benchdog-fastapi[jinja]`. The function needs the `benchdog.flags` dependency on the
route.

```python
from benchdog_fastapi.templating import flag_enabled

templates.env.globals["flag_enabled"] = flag_enabled
```

```jinja
{% if flag_enabled("new-checkout") %}...{% endif %}
```

## Schedules

Run the command from cron, for example each minute. It writes the due
[schedule](/operations/lifecycle.md) steps into the flags, with an audit entry. The argument is
the import path of your `Benchdog`.

```bash
python -m benchdog_fastapi.schedules myapp.flags:benchdog
```

## Authz

The same package has the [Authz](/authz/python.md) dependencies, and `sql_filter`, which turns
a query plan into a SQLAlchemy `WHERE` clause.

## Limits

- uvicorn waits for open responses when it stops, and a dashboard stream does not end by itself.
  Set `--timeout-graceful-shutdown`.
- Nothing records the usage counts on the flag page yet.
