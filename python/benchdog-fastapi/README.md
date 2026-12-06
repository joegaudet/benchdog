# benchdog-fastapi

[Benchdog](https://joegaudet.com/benchdog/) feature flags and Authz for FastAPI. The package has:

- A flag store on SQLAlchemy, with an Alembic script.
- The admin API and the dashboard, at one mount point.
- A dependency that gives each request a flag client and the actor.
- The `flag_enabled` function for Jinja templates.
- The `benchdog_fastapi.schedules` command, for cron.
- Authz: dependencies for the principal, a check and `scope`, and a SQLAlchemy filter.
- Authz on the JSON:API routes of millwork-fastapi, for Ember WarpDrive.

## Install

```bash
pip install "benchdog-fastapi[sqlalchemy]"   # Add "jinja" for the template function.
pip install "benchdog-fastapi[jsonapi]"      # Authz on the JSON:API routes.
```

The tables are on `benchdog_fastapi.models.metadata`. Make them with
`metadata.create_all(engine)`, or add `metadata` to the target metadata of Alembic. To use the
Alembic script, copy `benchdog_fastapi/migrations/alembic_benchdog_tables.py` into the `versions`
folder. Then set its `down_revision` to the current head (`alembic heads`). The tables are the
same as the tables of `benchdog-django`.

## Settings

```python
from sqlalchemy import create_engine

from benchdog_fastapi.flags import Benchdog

benchdog = Benchdog(
    engine=create_engine(os.environ["DATABASE_URL"]),  # The flags and the approval requests.
    # The order is the promotion order. A protected environment needs an approval for a change.
    environments=[
        {"name": "development", "promotes_to": "production"},
        {"name": "production", "protected": True},
    ],
    environment="production",  # The environment of the flag client. Default: the first one.
    authenticate=authenticate,  # (request) -> {"id": ..., "name": ...} or None
    role_for=role_for,  # (user, environment) -> "viewer" ... "admin" or None
    actor_for=actor_for,  # (request, user) -> {"id": "user:42"} or None
    groups=GROUPS,  # {"staff": lambda actor: ...}
    cron_secret=os.environ["BENCHDOG_CRON_SECRET"],  # Turns on POST api/cron/schedules.
    references=REFERENCES,  # The output of `benchdog refs --json`.
    audience=AUDIENCE,  # {"groups": [...], "actor_types": [...], "lookup_actors": fn}
)
```

The options are the keys of the `BENCHDOG` setting of `benchdog-django`. `environments`,
`authenticate` and `role_for` are necessary. The `store` option replaces the SQLAlchemy store,
for example with a `benchdog.MemoryStore()` in tests. With no `engine`, the approval requests are
in memory.

```python
# myapp/flags.py
def authenticate(request):
    user = request.session.get("user")  # Your sign-in.
    return {"id": str(user["id"]), "name": user["name"]} if user else None


def role_for(user, environment):
    return "admin"


def actor_for(request, user):
    return {"id": f"user:{user['id']}"} if user else None
```

`authenticate` can be `async`. `role_for` and `actor_for` run in a thread. The store does blocking
I/O on a SQLAlchemy `Engine`, so the routes call it in a thread. An `AsyncEngine` does not fit.

The package includes the dashboard. `dashboard_dir` serves another build.

## URLs

```python
app = FastAPI()
app.include_router(benchdog.router, prefix="/benchdog")
```

The dashboard is at `benchdog/`, and the API is at `benchdog/api/`. The routes are not in the
OpenAPI document of the app. To prevent CSRF, a write that has no `Authorization` or
`X-Benchdog-Source` header is not signed in. The dashboard sends `X-Benchdog-Source`.

## Flags in a route and a template

```python
from typing import Annotated

from fastapi import Depends, Request
from fastapi.templating import Jinja2Templates

from benchdog_fastapi.flags import Flags
from benchdog_fastapi.templating import flag_enabled

templates = Jinja2Templates(directory="templates")
templates.env.globals["flag_enabled"] = flag_enabled


@app.get("/checkout")
def checkout(request: Request, flags: Annotated[Flags, Depends(benchdog.flags)]):
    if flags.enabled("new-checkout"):
        ...
    theme = flags.value("theme", "light")
    return templates.TemplateResponse(request, "checkout.html")
```

```jinja
{% if flag_enabled("new-checkout") %}...{% endif %}
```

`flags.client` is the flag client, and `flags.actor` is the actor of the request. The template
function needs the `benchdog.flags` dependency on the route. To give it to each route, use
`FastAPI(dependencies=[Depends(benchdog.flags)])`. Evaluation does no I/O. Each request reads the
store version, and the client loads the flag set again when the version changes.

## Schedules

Run this command from cron, for example each minute. The argument is the import path of your
`Benchdog`:

```bash
python -m benchdog_fastapi.schedules myapp.flags:benchdog
```

The evaluator applies due schedule steps at read time. The command writes them into the flags,
with an audit entry.

## Authz

The package has dependencies for the principal of a request, for a check, and for `scope`. It uses
`benchdog-authz`.

Benchdog does not do the login flow. Your app checks the token (for example with PyJWT) and
gives the principal.

### Set up

```python
from benchdog_authz import create_authz, memory_engine
from benchdog_authz.claims import map_auth0_claims
from fastapi import FastAPI, Request

from benchdog_fastapi import setup_authz

app = FastAPI()
authz = create_authz(memory_engine(policy), grants=grants)


def principal(request: Request):
    claims = check_token(request.headers.get("authorization"))  # Your PyJWT check.
    return map_auth0_claims(claims) if claims else None


setup_authz(app, authz, principal=principal)
```

`principal` can be `async`. A `principal` that does blocking I/O must be `async`, or it stops
the event loop. `setup_authz` also takes `context`: `(request) -> Context`.

### Routes

```python
from typing import Annotated

from benchdog_authz import Decision, Principal, QueryPlan
from fastapi import Depends

from benchdog_fastapi import require_can, require_principal, scope


def invoice(id: str):
    return {"kind": "invoice", "id": id, "attributes": {"ownerId": owner_of(id)}}


@app.get("/invoices/{id}")
def show(id: str, decision: Annotated[Decision, Depends(require_can("read", invoice))]): ...


@app.get("/invoices")
def index(plan: Annotated[QueryPlan, Depends(scope("read", "invoice"))]): ...


@app.get("/me")
def me(p: Annotated[Principal, Depends(require_principal)]): ...
```

- `principal`: the principal of the request, or `None`.
- `require_principal`: the principal. With no principal, the response is 401.
- `require_can(action, resource)`: the check. `resource` is a dependency too: FastAPI gives it
  the path parameters by their names. The dependency gives the decision.
- `scope(action, kind)`: the query plan. Give it to `sql_filter`.

A response of 401 has the body `{"error": "unauthenticated"}`. A response of 403 has
`{"error": "forbidden", "reason": ..., "policy": ...}`. A failed check gives 403 with the reason
`ERROR`. An error never allows. The check runs in a thread, because the grant store can do
blocking I/O.

### SQLAlchemy

```python
from sqlalchemy import select

from benchdog_fastapi.query import model_resource, sql_filter


def invoice_row(id: int, db: Db) -> Invoice:
    row = db.get(Invoice, id)
    if row is None:
        raise HTTPException(404)
    return row


def invoice(row: Annotated[Invoice, Depends(invoice_row)]):
    return model_resource("invoice", row)


@app.get("/invoices/{id}")
def show(
    row: Annotated[Invoice, Depends(invoice_row)],
    decision: Annotated[Decision, Depends(require_can("read", invoice))],
): ...


@app.get("/invoices")
def index(plan: Annotated[QueryPlan, Depends(scope("read", "invoice"))], db: Db):
    columns = {"resource.id": Invoice.id, "resource.attributes.ownerId": Invoice.owner_id}
    return db.scalars(select(Invoice).where(sql_filter(plan, columns))).all()
```

`model_resource(kind, row)` gives the resource of a row. A row with an `authz_resource()` method
gives its own resource. Any other row gives its primary key as the id. FastAPI calls a
dependency one time for each request, so the route and the check get the same row.

`sql_filter` turns a query plan into a `WHERE` clause for any `select()`. A column can be a
mapped attribute, a table column or a column of the select. It keeps the null rules of SPEC
11.3: a comparison with a NULL column is false, also `ne` and `not in`. A plan that it cannot
turn into a filter raises `UnsupportedPlanError`. Then check each record.

### JSON:API routes

`benchdog_fastapi.jsonapi` puts Authz on the JSON:API routes of
[millwork-fastapi](https://github.com/joegaudet/millwork/tree/main/python/millwork-fastapi).
millwork-fastapi is a thin layer on fastapi-jsonapi, for Ember WarpDrive. fastapi-jsonapi does
the routes, the filters, the sort, `include`, the sparse fieldsets and the pages. `AuthzView`
is the FastAPI form of `AuthzPermission` of Django REST framework.

Install `benchdog-fastapi[jsonapi]` and an async database driver, such as `asyncpg` or
`aiosqlite`. Until millwork-fastapi is on PyPI, install it from Git:

```toml
[tool.uv.sources]
millwork-fastapi = { git = "https://github.com/joegaudet/millwork", subdirectory = "python/millwork-fastapi", rev = "6638bdcf317b4564c1267cd43237d589e6009909" }
```

`benchdog_fastapi.jsonapi` imports `millwork_fastapi`. Import one of them before anything
imports `fastapi_jsonapi`.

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

The view checks each operation. The action of an operation is in `OPERATION_ACTIONS`.

| Request                       | What the view does                                                                                                                 | Django REST framework                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `GET /invoices`               | Adds the `WHERE` clause of `scope(principal, "read", kind)` to the base query. The filters, the sort and the pages apply after it. | `scope` and `q_filter` in `get_queryset`.              |
| `GET /invoices/1`             | A row out of the scope is a 404. Then a check of `read` on the row: a denial is a 403.                                             | A 404 from the queryset, then `has_object_permission`. |
| `PATCH`, `DELETE /invoices/1` | The same 404. Then a check of `update` or `delete` on the row, before the change.                                                  | The same.                                              |
| `DELETE /invoices`            | A check of `delete` on each row. One denial is a 403, and the view deletes nothing.                                                | No bulk delete.                                        |
| `POST /invoices`              | A check of `create` on the resource of the body.                                                                                   | `get_authz_resource(request)` in `has_permission`.     |
| No principal                  | 401.                                                                                                                               | 401.                                                   |

`meta.total` and the pagination links count only the rows that the principal can read. A row
that the principal cannot read gives the same 404 as a row that is not there. The atomic
operations (`POST /operations`) use the same view, so they get the same checks.

For `POST`, the kind is `authz_kind`, or else the resource type. The view reads the body that
fastapi-jsonapi validated. `authz_attributes` gives the attributes of the resource: the value of
an attribute of the body, or the id of a related resource (a string). A body with another
`data.type` is a 409. To make the resource yourself, override `authz_create_resource(data)`. To
change the resource of a row, override `authz_resource(row)`.

`authz_columns` must give a column for each reference of the plan. A plan always reads
`resource.tenant`: with no tenant column, give `null()`. When a reference has no column, or the
engine cannot make a plan, the plan cannot be a filter (`UnsupportedPlanError`). Then the view
checks each row with `authz.can`, as on Django:

- A list loads each row of the base query and checks `read` on each. It keeps the rows that the
  principal can read (`WHERE id IN (...)`), so the filters, the sort and the pages still work.
  This is slow on a big table. Give a column for each reference.
- A detail loads the row and checks `read`. A row that the principal cannot read is a 404.

A failure of `scope`, for example when the grant store is down, is a 403 with the reason
`ERROR`, the same as a failed check.

The 401 and the 403 have the bodies of the other Benchdog routes: `{"error": "unauthenticated"}`
and `{"error": "forbidden", "reason": ..., "policy": ...}`, as `application/json`. They are not
JSON:API error documents. millwork-fastapi makes an `HTTPException` into a JSON:API error, and
keeps only a text `detail`, so the reason and the policy would go. Thus the view raises
`AuthzDenied`, and the handler of `setup_authz` writes the body. The WarpDrive handler
`authzRequestHandler` of `@benchdog-ts/ember/authz` reads only the status. WarpDrive puts the
body in `error.content`.

Limits of the JSON:API routes:

- `include` adds the related resources of the allowed rows. The view does not check them.
  Nested serializers of Django REST framework do the same.
- A relationship route (`/invoices/1/relationships/customer`) uses the view of the related
  kind. It does not check the parent row.
- The view does not check the ids of related resources in a `POST` or a `PATCH` body.
- FastAPI reads the body before the view gets the principal. Thus a body that is not valid gives
  a 422 before the 401.

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

The store, filter and JSON:API tests also run on PostgreSQL when `BENCHDOG_TEST_POSTGRES_URL`
is set.
`test-apps/django` runs the HTTP contract suite (`packages/api-tests`) against
`tests/admin_api_server.py`, and the authz host contract (`packages/authz-tests`) against
`tests/contract_server.py`, from `pnpm python:check`.

## Limits

- uvicorn waits for open responses when it stops, and a dashboard stream does not end by itself.
  Set `--timeout-graceful-shutdown`.
- Nothing records the usage counts on the flag page yet.
