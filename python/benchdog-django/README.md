# benchdog-django

[Benchdog](https://joegaudet.com/benchdog/) feature flags for Django 4.2 and later. The app has:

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
    "dashboard_dir": "/srv/app/node_modules/@benchdog-ts/dashboard/dist",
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

`dashboard_dir` is the `dist/` folder of the npm package `@benchdog-ts/dashboard`. This package
does not include the dashboard files yet.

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

## Checks

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

`test-apps/django` is a small Django project with this app. The HTTP contract suite
(`packages/api-tests`) runs against it from `pnpm python:check`.
