# Python quick start

`benchdog-authz` is the Python core. It is synchronous. Each host passes the same contract as the
Node hosts.

```bash
pip install "benchdog-django[authz]"   # Django. Use "benchdog-django[drf]" for DRF.
pip install benchdog-fastapi            # FastAPI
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
