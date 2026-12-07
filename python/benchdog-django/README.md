# benchdog-django

[Benchdog](https://ember-workbench.dev/benchdog/) feature flags for Django 4.2 and later. The app has:

- A flag store on the Django ORM, with migrations.
- The admin API and the dashboard, at one mount point.
- A middleware that puts a flag client and the actor on each request.
- The `flag_enabled` template tag.
- The `benchdog_schedules` command, for cron.

## Install

```bash
pip install benchdog-django
python manage.py migrate
```

## Settings

```python
INSTALLED_APPS = [..., "benchdog_django"]

MIDDLEWARE = [
    ...,
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "benchdog_django.middleware.BenchdogMiddleware",  # After the authentication middleware.
]

BENCHDOG = {
    # The order is the promotion order. A protected environment needs an approval for a change.
    "environments": [
        {"name": "development", "promotes_to": "production"},
        {"name": "production", "protected": True},
    ],
    "environment": "production",  # The environment of the flag client. Default: the first one.
    "authenticate": "myapp.flags.authenticate",  # (request) -> {"id": ..., "name": ...} or None
    "role_for": "myapp.flags.role_for",  # (user, environment) -> "viewer" ... "admin" or None
    "actor_for": "myapp.flags.actor_for",  # (request, user) -> {"id": "user:42"} or None
    "groups": "myapp.flags.GROUPS",  # {"staff": lambda actor: ...}
    "cron_secret": os.environ["BENCHDOG_CRON_SECRET"],  # Turns on POST api/cron/schedules.
    "references": "myapp.flags.references",  # The output of `benchdog refs --json`.
    "audience": "myapp.flags.AUDIENCE",  # {"groups": [...], "actor_types": [...], "lookup_actors": fn}
}
```

A text value of an object key is a dotted import path. You can also give the object.
`environments` and `authenticate` are necessary. The `store` key replaces the ORM store, for
example with a `benchdog.MemoryStore()` in tests.

```python
# myapp/flags.py
def authenticate(request):
    user = request.user
    return {"id": str(user.pk), "name": user.get_full_name()} if user.is_authenticated else None


def role_for(user, environment):
    return "admin"


def actor_for(request, user):
    return {"id": f"user:{user['id']}"} if user else None
```

The package includes the dashboard. `dashboard_dir` serves another build.

## URLs

```python
urlpatterns = [path("benchdog/", include("benchdog_django.urls"))]
```

The dashboard is at `benchdog/`, and the API is at `benchdog/api/`. The API does not use the
Django CSRF check. To prevent CSRF, a write that has no `Authorization` or `X-Benchdog-Source`
header is not signed in. The dashboard sends `X-Benchdog-Source`.

## Flags in a view and a template

```python
from benchdog_django.middleware import BenchdogRequest


def checkout(request: BenchdogRequest):
    if request.benchdog.enabled("new-checkout", request.benchdog_actor):
        ...
    theme = request.benchdog.value("theme", request.benchdog_actor, "light")
```

```django
{% load benchdog %}
{% flag_enabled "new-checkout" as on %}
{% if on %}...{% endif %}
```

The template tag needs the `request` context processor. Evaluation does no I/O. Each request
reads the store version, and the client loads the flag set again when the version changes.

## Schedules

Run this command from cron, for example each minute:

```bash
python manage.py benchdog_schedules
```

The evaluator applies due schedule steps at read time. The command writes them into the flags,
with an audit entry.

## Authz

`benchdog_django.authz` gives Benchdog Authz (RBAC and ABAC) to Django. Only a host that
imports it needs `benchdog-authz`:

```bash
pip install "benchdog-django[authz]"   # Or "benchdog-django[drf]" for Django REST framework.
```

```python
BENCHDOG_AUTHZ = {
    "authz": "myapp.authz.AUTHZ",  # A benchdog_authz.Authz. Necessary.
    "principal": "myapp.authz.principal",  # (request) -> Principal or None
    "user_principal": "myapp.authz.user_principal",  # (user) -> Principal or None, for has_perm
    "context": "myapp.authz.context",  # (request) -> Context
    "resource": "myapp.authz.resource",  # (kind, obj) -> Resource, for has_perm with an object
}
```

Only `authz` is necessary. The default `principal` is the `user_principal` of `request.user`.
The default `user_principal` gives a signed-in, active user with the primary key as its id and
no claim roles. Then the roles come from the grant store.

### View decorators

```python
from benchdog_django.authz import authz_required, principal_of, principal_required, q_filter, scope


@authz_required("read", lambda request, id: invoice_resource(id))
def show(request, id): ...


@principal_required
def index(request):
    plan = scope(request, "read", "invoice")
    fields = {"resource.id": "pk", "resource.attributes.ownerId": "owner_id"}
    invoices = Invoice.objects.filter(q_filter(plan, fields))
```

A response of 401 has the body `{"error": "unauthenticated"}`. A response of 403 has
`{"error": "forbidden", "reason": ..., "policy": ...}`. A failed check gives 403 with the reason
`ERROR`. An error never allows. `decision_of(request)` gives the decision in the view.

`q_filter` turns a query plan into a `Q`. It keeps the null rules of SPEC 11.3: a comparison
with a NULL column is false, also `ne` and `not in`. A plan that it cannot turn into a filter
raises `UnsupportedPlanError`. Then check each record.

### The auth backend

```python
AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
    "benchdog_django.authz.backend.AuthzBackend",
]
```

`user.has_perm("invoice.read", invoice)` asks Authz for the action `read` on the kind
`invoice`. The object becomes the resource: an object with an `authz_resource()` method gives
its own resource, and any other model gives its primary key as the id. The backend needs
`django.contrib.auth`. Django allows a permission when one backend allows it. Thus a deny rule
and a failed check raise `PermissionDenied`, and Django does not ask the other backends.

### Django REST framework

```python
from benchdog_django.authz.drf import AuthzPermission


class InvoiceViewSet(ModelViewSet):
    permission_classes = (AuthzPermission,)
    authz_kind = "invoice"
```

`has_object_permission` checks the object of the view. A view with
`get_authz_resource(request)` gets its check in `has_permission`. The action is
`view.authz_action`, else the action of the viewset or of the HTTP method (`read`, `create`,
`update`, `delete`). `principal_of(request)` and `scope(request, action, kind)` of
`benchdog_django.authz.drf` read the DRF request.

### Sign-in libraries

Benchdog does not do the login flow. These functions read the data of the sign-in library and
give it to a claim mapper of `benchdog_authz.claims`. They do not import the libraries.

- `django-allauth`: `allauth_principal(SocialAccount.objects.filter(user=request.user),
  provider="auth0", mapper=map_auth0_claims)`. `allauth_claims(account)` reads `extra_data`.
- `mozilla-django-oidc`: set `OIDC_STORE_ID_TOKEN = True`. Then
  `mozilla_oidc_principal(request.session)` reads the ID token that the library checked and
  keeps in the session.

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

`test-apps/django` is a small Django project with this app. The HTTP contract suite
(`packages/api-tests`) runs against it from `pnpm python:check`. The authz host contract
(`packages/authz-tests`) runs against its Django views and its Django REST framework views
(`project/authz.py`).
