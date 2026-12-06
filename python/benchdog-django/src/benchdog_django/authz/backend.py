"""An auth backend: ``user.has_perm("invoice.read", invoice)`` asks Authz."""

from typing import Any

from django.contrib.auth.backends import BaseBackend
from django.core.exceptions import PermissionDenied
from django.db.models import Model

from . import conf


class AuthzBackend(BaseBackend):
    """Answers ``has_perm`` with an Authz check. It does not sign users in.

    The permission ``invoice.read`` is the action ``read`` on the kind ``invoice``. The object
    becomes the resource (the ``resource`` key of ``BENCHDOG_AUTHZ``). With no object, the
    resource has only the kind.

    Django allows a permission when one backend allows it. Thus a deny rule (reason ``DENY``)
    and a failed check (reason ``ERROR``) raise ``PermissionDenied``: Django then stops and does
    not ask the other backends. ``NO_MATCH`` gives ``False``, and the other backends can allow.
    """

    def authenticate(self, request: Any, **credentials: Any) -> None:
        return None

    def has_perm(self, user_obj: Any, perm: str, obj: Model | None = None) -> bool:
        principal = conf.user_principal(user_obj)
        if principal is None:
            return False
        try:
            kind, action = conf.split_permission(perm)
        except ValueError:
            return False
        try:
            resource = conf.resource(kind, obj)
        except Exception:
            raise PermissionDenied("ERROR") from None
        decision = conf.authz().can(principal, action, resource)
        if decision["allow"]:
            return True
        if decision["reason"] in ("DENY", "ERROR"):
            raise PermissionDenied(decision["reason"])
        return False
