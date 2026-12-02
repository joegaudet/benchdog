"""The ``BENCHDOG`` setting.

The keys are the options of the Express host: ``store``, ``environments``, ``authenticate``,
``role_for``, ``actor_for``, ``cron_secret``, ``references``, ``groups`` and ``audience``. Also
``environment`` (the environment of the flag client; default: the first environment) and
``dashboard_dir`` (the folder of the built dashboard). A text value of an object key is a dotted
import path, for example ``"myapp.flags.authenticate"``.
"""

from typing import Any

from benchdog import FlagStore
from benchdog.admin_api import Environment, User
from django.conf import settings
from django.http import HttpRequest
from django.utils.module_loading import import_string

OBJECTS = {"store", "authenticate", "role_for", "actor_for", "references", "groups", "audience"}


def setting(name: str, default: Any = None) -> Any:
    """One key of the ``BENCHDOG`` setting. A dotted path of an object key gives the object."""
    value = settings.BENCHDOG.get(name, default)
    return import_string(value) if name in OBJECTS and isinstance(value, str) else value


def environments() -> list[Environment]:
    found: list[Environment] = setting("environments")
    return found


def environment() -> str:
    """The environment of the flag client."""
    name: str = setting("environment") or environments()[0]["name"]
    return name


def actor(request: HttpRequest, user: User | None) -> dict[str, Any] | None:
    """The actor of a request: from the ``actor_for`` setting, or ``{"id": user["id"]}``."""
    custom = setting("actor_for")
    if custom:
        found: dict[str, Any] | None = custom(request, user)
        return found
    return {"id": user["id"]} if user else None


def store() -> FlagStore:
    """The ``store`` setting, or the store on the Django ORM."""
    from .store import DjangoStore

    found: FlagStore = setting("store") or DjangoStore()
    return found
