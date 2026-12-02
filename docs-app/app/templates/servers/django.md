# Django

The `benchdog-django` app keeps the flags in your database with the Django ORM. It serves the
admin API and the dashboard, and it puts a flag client on each request. It needs Python 3.11 and
Django 4.2 or later. The app passes the same HTTP contract as the Node hosts.

## Install

The package is not on PyPI yet. Until the first Python release, add it from a checkout of the
Benchdog repository, for example as a uv path dependency on `python/benchdog-django`. Then make
the tables:

```bash
python manage.py migrate
```

## Settings

```python
INSTALLED_APPS = [..., "benchdog_django"]

MIDDLEWARE = [
    ...,
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "benchdog_django.middleware.BenchdogMiddleware",
]

BENCHDOG = {
    "environments": [
        {"name": "development", "promotes_to": "production"},
        {"name": "production", "protected": True},
    ],
    "environment": "production",
    "authenticate": "myapp.flags.authenticate",
    "role_for": "myapp.flags.role_for",
    "actor_for": "myapp.flags.actor_for",
    "groups": "myapp.flags.GROUPS",
    "cron_secret": os.environ["BENCHDOG_CRON_SECRET"],
    "dashboard_dir": "/srv/app/node_modules/@benchdog-ts/dashboard/dist",
}
```

The keys are the options of the [Express](/servers/express.md) host, in snake case. A text value
is a dotted import path, or you can give the object. `environments` and `authenticate` are
necessary. `environment` is the environment of the flag client on each request; the default is
the first one. A protected environment needs an approval for a change.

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

`dashboard_dir` is the `dist/` folder of the npm package `@benchdog-ts/dashboard`. The Python
package does not include the dashboard files yet.

## URLs

```python
urlpatterns = [path("benchdog/", include("benchdog_django.urls"))]
```

The dashboard is at `benchdog/`, and the admin API is at `benchdog/api/`. The API does not use
the Django CSRF check. A write without an `Authorization` or an `X-Benchdog-Source` header is
not signed in, and a form on another site cannot send these headers.

## Flags in a view

```python
from benchdog_django.middleware import BenchdogRequest


def checkout(request: BenchdogRequest):
    if request.benchdog.enabled("new-checkout", request.benchdog_actor):
        ...
    theme = request.benchdog.value("theme", request.benchdog_actor, "light")
```

Evaluation does no I/O. Each request reads the store version, and the client loads the flags
again only when the version changes.

## Flags in a template

The tag needs the `request` context processor.

```django
{% load benchdog %}
{% flag_enabled "new-checkout" as on %}
{% if on %}...{% endif %}
```

## Schedules

Run the command from cron, for example each minute. It writes the due
[schedule](/operations/lifecycle.md) steps into the flags, with an audit entry.

```bash
python manage.py benchdog_schedules
```

## Without Django

The `benchdog` package has the store, the client and the admin API with no Django import.
`create_admin_api(...)` returns a handler that takes a plain request and gives a plain response,
for other Python frameworks. `MemoryStore` keeps the flags in memory, for tests.

## Limits

- The dashboard stream holds one worker while a dashboard tab is open. Use a threaded or an
  async server for the dashboard, not a few sync workers.
- The usage counts on the flag page are not recorded yet.
