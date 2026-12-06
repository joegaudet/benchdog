"""The ``BENCHDOG_AUTHZ`` setting.

The keys:

- ``authz``: the ``benchdog_authz.Authz`` of the host. Necessary.
- ``principal``: ``(request) -> Principal | None``. Default: ``user_principal(request.user)``.
- ``user_principal``: ``(user) -> Principal | None``, for the auth backend. Default: a principal
  with the primary key of a signed-in, active user as its id, and no claim roles. Then the
  roles come from the grant store.
- ``context``: ``(request) -> Context``. Default: an empty context.
- ``resource``: ``(kind, obj) -> Resource``, for ``has_perm`` with an object. Default: see
  :func:`model_resource`.

A text value is a dotted import path, for example ``"myapp.authz.principal"``.
"""

from collections.abc import Callable
from typing import Any

from benchdog_authz import Authz, Context, Principal, Resource
from django.conf import settings
from django.db.models import Model
from django.utils.module_loading import import_string

SETTING = "BENCHDOG_AUTHZ"


def setting(name: str) -> Any:
    """One key of the ``BENCHDOG_AUTHZ`` setting. A dotted path gives the object."""
    value = getattr(settings, SETTING, {}).get(name)
    return import_string(value) if isinstance(value, str) else value


def authz() -> Authz:
    found = setting("authz")
    if not isinstance(found, Authz):
        raise ValueError(f"Benchdog Authz: set {SETTING}['authz'] to an Authz.")
    return found


def default_user_principal(user: Any) -> Principal | None:
    """A principal for a signed-in, active Django user: the primary key is the id."""
    if user is None or not getattr(user, "is_authenticated", False):
        return None
    if not getattr(user, "is_active", True):
        return None
    return {"id": str(user.pk), "kind": "user", "roles": [], "attributes": {}}


def user_principal(user: Any) -> Principal | None:
    """The principal of a Django user, from the ``user_principal`` key."""
    custom: Callable[[Any], Principal | None] | None = setting("user_principal")
    return (custom or default_user_principal)(user)


def principal(request: Any) -> Principal | None:
    """The principal of a request, from the ``principal`` key."""
    custom: Callable[[Any], Principal | None] | None = setting("principal")
    if custom is not None:
        return custom(request)
    return user_principal(getattr(request, "user", None))


def context(request: Any) -> Context:
    """The context of a request, from the ``context`` key."""
    custom: Callable[[Any], Context] | None = setting("context")
    return custom(request) if custom is not None else {}


def model_resource(kind: str, obj: Model | None) -> Resource:
    """The default resource of an object.

    With no object, the resource has only the kind. An object with an ``authz_resource()``
    method gives its own resource. Any other object gives its primary key as the id, and no
    attributes.
    """
    if obj is None:
        return {"kind": kind, "attributes": {}}
    custom = getattr(obj, "authz_resource", None)
    if callable(custom):
        found: Resource = custom()
        return found
    return {"kind": kind, "id": str(obj.pk), "attributes": {}}


def resource(kind: str, obj: Model | None) -> Resource:
    """The resource of an object, from the ``resource`` key."""
    custom: Callable[[str, Model | None], Resource] | None = setting("resource")
    return (custom or model_resource)(kind, obj)


def split_permission(perm: str) -> tuple[str, str]:
    """``invoice.read`` is the kind ``invoice`` and the action ``read`` (SPEC 11.1)."""
    kind, dot, action = perm.rpartition(".")
    if not dot or not kind or not action:
        raise ValueError(f"Benchdog Authz: {perm!r} is not a permission <kind>.<action>.")
    return kind, action
