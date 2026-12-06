# Python quick start

`benchdog-authz` is the Python core. It is synchronous. Each host passes the same contract as the
Node hosts.

```bash
pip install "benchdog-django[authz]"   # Django. Use "benchdog-django[drf]" for DRF.
pip install benchdog-fastapi            # FastAPI. Use "benchdog-fastapi[jsonapi]" for JSON:API.
pip install benchdog-flask              # Flask
pip install benchdog-celery             # Celery
```

## Django

```python
# settings.py
BENCHDOG_AUTHZ = {"authz": "myapp.authz.AUTHZ", "principal": "myapp.authz.principal"}
```

```python
from benchdog_django.authz import authz_required, principal_required, q_filter, scope


@authz_required("read", lambda request, id: invoice_resource(id))
def show(request, id): ...


@principal_required
def index(request):
    plan = scope(request, "read", "invoice")
    invoices = Invoice.objects.filter(q_filter(plan, {"resource.id": "pk"}))
```

- The auth backend `benchdog_django.authz.backend.AuthzBackend` answers `user.has_perm`. A deny
  raises `PermissionDenied`, so it wins over the other backends.
- DRF: `AuthzPermission` in `benchdog_django.authz.drf`.
- Readers for `django-allauth` and `mozilla-django-oidc`.

## FastAPI

```python
from typing import Annotated

from fastapi import Depends
from benchdog_fastapi import require_can, setup_authz

setup_authz(app, AUTHZ, principal=principal_from_request)


@app.get("/invoices/{id}")
def show(id: str, decision: Annotated[Decision, Depends(require_can("read", invoice))]): ...
```

`invoice` is a dependency too: FastAPI gives it the path parameters by name.

```python
from benchdog_fastapi.query import model_resource, sql_filter


@app.get("/invoices")
def index(plan: Annotated[QueryPlan, Depends(scope("read", "invoice"))], db: Db):
    columns = {"resource.id": Invoice.id, "resource.attributes.ownerId": Invoice.owner_id}
    return db.scalars(select(Invoice).where(sql_filter(plan, columns))).all()
```

- `sql_filter` turns a query plan into a SQLAlchemy `WHERE` clause, with the null rules of SPEC
  11.3. Install `benchdog-fastapi[sqlalchemy]`.
- `model_resource(kind, row)` gives the resource of a row, for the resource dependency of
  `require_can`.

### JSON:API routes

`benchdog_fastapi.jsonapi` puts Authz on the JSON:API routes of
[millwork-fastapi](https://github.com/joegaudet/millwork/tree/main/python/millwork-fastapi), a
thin layer on fastapi-jsonapi for Ember WarpDrive. fastapi-jsonapi does the routes, the filters,
the sort, `include`, the sparse fieldsets and the pages. `AuthzView` is the FastAPI form of
`AuthzPermission` of Django REST framework.

Install `benchdog-fastapi[jsonapi]`. Until millwork-fastapi is on PyPI, install it from Git: see
[FastAPI](/servers/fastapi.md).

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

## Flask

```python
from benchdog_flask import FlaskAuthz, authz_required

FlaskAuthz(app, authz=AUTHZ, principal=principal_from_request)


@app.get("/invoices/<id>")
@authz_required("read", lambda id: invoice_resource(id))
def show(id): ...
```

## Celery

`PrincipalTask` puts the principal in the task header `benchdog_principal`, and the task runs as
it. `require_can` checks again in the worker.
