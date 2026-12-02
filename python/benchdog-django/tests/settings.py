"""Django settings for the tests. Users sign in with ``Authorization: Bearer <id>``."""

from pathlib import Path
from typing import Any

from django.http import HttpRequest

SECRET_KEY = "benchdog-django-tests"
USE_TZ = True
ROOT_URLCONF = "tests.urls"
INSTALLED_APPS = ["benchdog_django"]
MIDDLEWARE = ["benchdog_django.middleware.BenchdogMiddleware"]
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
        # A file, so that the threads of the concurrent store case share one database.
        "TEST": {"NAME": str(Path(__file__).parent / ".test.sqlite3")},
    }
}
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates"}]


def authenticate(request: HttpRequest) -> dict[str, Any] | None:
    user = request.headers.get("Authorization", "").removeprefix("Bearer ")
    return {"id": user} if user else None


def role_for(user: dict[str, Any], environment: str) -> str | None:
    return "admin" if user["id"] == "alice" else "viewer"


BENCHDOG = {
    "environments": [{"name": "development", "promotes_to": "production"}, {"name": "production"}],
    "environment": "production",
    "authenticate": authenticate,
    "role_for": "tests.settings.role_for",
    "groups": {"staff": lambda actor: actor["id"] == "user:alice"},
    "dashboard_dir": Path(__file__).parent / "dashboard",
}
