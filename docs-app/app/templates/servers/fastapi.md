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

## JSON:API routes

`benchdog_fastapi.jsonapi` puts Authz on the JSON:API routes of
[millwork-fastapi](https://github.com/joegaudet/millwork/tree/main/python/millwork-fastapi), a
thin layer on fastapi-jsonapi for Ember WarpDrive. fastapi-jsonapi does the routes, the filters,
the sort, `include`, the sparse fieldsets and the pages. `AuthzView` is the FastAPI form of
`AuthzPermission` of Django REST framework.

Install `benchdog-fastapi[jsonapi]` and an async database driver, such as `asyncpg` or
`aiosqlite`. Until millwork-fastapi is on PyPI, install it from Git, at a commit:

```bash
pip install "benchdog-fastapi[jsonapi]" \
  "millwork-fastapi @ git+https://github.com/joegaudet/millwork@6638bdcf317b4564c1267cd43237d589e6009909#subdirectory=python/millwork-fastapi"
```

Import `benchdog_fastapi.jsonapi` (or `millwork_fastapi`) before anything imports
`fastapi_jsonapi`.

```python
from benchdog_fastapi.jsonapi import AuthzView  # first: it imports millwork_fastapi

# isort: split

from typing import Any, ClassVar

from fastapi import Depends, FastAPI
from millwork_fastapi import ApplicationBuilder, BaseModel, Operation, OperationConfig, View
from pydantic import ConfigDict
from sqlalchemy import null, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from benchdog_fastapi import setup_authz


class Base(DeclarativeBase):
    pass


class Invoice(Base):
    __tablename__ = "invoices"
    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str]
    owner_id: Mapped[str]
    paid: Mapped[bool] = mapped_column(default=False)

    def authz_resource(self):
        return {
            "kind": "invoice",
            "id": str(self.id),
            "attributes": {"ownerId": self.owner_id, "paid": self.paid},
        }


class InvoiceSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: str
    owner_id: str
    paid: bool = False


class Dependencies(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    session: AsyncSession = Depends(get_session)  # Your dependency that gives a session.


def data_layer_kwargs(view: View, dto: Dependencies) -> dict[str, Any]:
    # The base query. Add the filters of your app here. Authz adds its filter to it.
    return {"session": dto.session, "query": select(view.model)}


class InvoiceView(AuthzView):
    # The column of each reference of a plan. Give the values of authz_resource().
    authz_columns = {
        "resource.tenant": null(),  # The table has no tenant column.
        "resource.attributes.ownerId": Invoice.owner_id,
        "resource.attributes.paid": Invoice.paid,
    }
    # For POST: each attribute of the resource, and the field of the body that gives it.
    authz_attributes = {"ownerId": "owner_id"}
    operation_dependencies: ClassVar[dict[Operation, OperationConfig]] = {
        Operation.ALL: OperationConfig(
            dependencies=Dependencies, prepare_data_layer_kwargs=data_layer_kwargs
        ),
    }


app = FastAPI()
setup_authz(app, authz, principal=principal)  # Necessary: the view uses it.
builder = ApplicationBuilder(app)
builder.add_resource(
    path="/invoices",
    tags=["invoices"],
    resource_type="invoice",
    view=InvoiceView,
    model=Invoice,
    schema=InvoiceSchema,
)
builder.initialize()
```

- A list adds the `WHERE` clause of `scope(principal, "read", kind)` to the base query of
  `prepare_data_layer_kwargs`. The filters, the sort and the pages apply after it, so
  `meta.total` and the links count only the rows that the principal can read.
- A detail `GET` of a row out of the scope is a 404, the same as a row that is not there. Then
  the view checks `read` on the row.
- `PATCH` and `DELETE` give the same 404. Then the view checks `update` or `delete` on the row,
  before the change. A denial is a 403.
- `POST` checks `create` on the resource of the body. The kind is `authz_kind`, or else the
  resource type. `authz_attributes` gives each attribute from a field of the body: an
  attribute, or the id of a related resource.
- With no principal, each route gives 401. The atomic operations get the same checks.

`authz_columns` must give a column for each reference of the plan. A plan always reads
`resource.tenant`: with no tenant column, give `null()`. When the plan cannot be a filter
(`UnsupportedPlanError`), the view checks each row with `authz.can`, as on Django. A list loads
each row of the base query and keeps the rows that the principal can read. This is slow on a big
table. A detail loads the row, and a row that the principal cannot read is a 404.

The 401 and the 403 keep the bodies of the other Benchdog routes, as `application/json`. They
are not JSON:API error documents: millwork-fastapi would keep only a text `detail`, and the
reason and the policy would go. `authzRequestHandler` reads only the status, so WarpDrive works
with these bodies.

## Limits

- uvicorn waits for open responses when it stops, and a dashboard stream does not end by itself.
  Set `--timeout-graceful-shutdown`.
- Nothing records the usage counts on the flag page yet.
- `include` adds the related resources of the allowed rows, with no check. A relationship route
  (`/invoices/1/relationships/customer`) does not check the parent row. The view does not check
  the ids of related resources in a body.
- On a JSON:API route, FastAPI reads the body before the view gets the principal. Thus a body
  that is not valid gives a 422 before the 401.
