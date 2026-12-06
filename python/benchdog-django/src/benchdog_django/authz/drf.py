"""A Django REST framework permission class that asks Authz.

Install ``benchdog-django[drf]``. Only this module imports ``rest_framework``.
"""

from typing import Any
from weakref import WeakKeyDictionary

from benchdog_authz import Outcome, Principal, QueryPlan, Resource, authorize, denied_body
from django.db.models import Model
from rest_framework.exceptions import APIException
from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.views import APIView

from . import conf

METHOD_ACTIONS: dict[str, str] = {
    "GET": "read",
    "HEAD": "read",
    "OPTIONS": "read",
    "POST": "create",
    "PUT": "update",
    "PATCH": "update",
    "DELETE": "delete",
}
"""The default action of each HTTP method."""

VIEWSET_ACTIONS: dict[str, str] = {
    "list": "read",
    "retrieve": "read",
    "create": "create",
    "update": "update",
    "partial_update": "update",
    "destroy": "delete",
}
"""The default action of each viewset action. Another viewset action (an ``@action``) is
its own name."""


class AuthzDenied(APIException):
    """A 401 or a 403 with the body of ``denied_body``."""

    def __init__(self, outcome: Outcome) -> None:
        super().__init__(denied_body(outcome))
        self.status_code = outcome.status


_PRINCIPALS: "WeakKeyDictionary[Request, Principal | None]" = WeakKeyDictionary()


def principal_of(request: Request) -> Principal | None:
    """The principal of a DRF request (the ``principal`` key of ``BENCHDOG_AUTHZ``), or
    ``None``.

    The setting gets the DRF request, so ``request.user`` is the user of the DRF
    authenticators. The request keeps the principal.
    """
    if request not in _PRINCIPALS:
        _PRINCIPALS[request] = conf.principal(request)
    return _PRINCIPALS[request]


def _principal(request: Request) -> Principal:
    principal = principal_of(request)
    if principal is None:
        raise AuthzDenied(Outcome(401))
    return principal


def scope(request: Request, action: str, kind: str) -> QueryPlan:
    """The plan of the resources of ``kind`` that the principal can ``action``.

    With no principal, the plan is ``"never"``.
    """
    principal = principal_of(request)
    if principal is None:
        return "never"
    return conf.authz().scope(principal, action, kind, conf.context(request))


def authz_action(request: Request, view: APIView) -> str:
    """The action of a request: ``view.authz_action``, else the viewset action, else the
    action of the HTTP method."""
    custom = getattr(view, "authz_action", None)
    if isinstance(custom, str):
        return custom
    viewset_action = getattr(view, "action", None)
    if isinstance(viewset_action, str):
        return VIEWSET_ACTIONS.get(viewset_action, viewset_action)
    method = request.method or "GET"
    return METHOD_ACTIONS.get(method.upper(), method.lower())


def _check(request: Request, view: APIView, resource: Resource) -> bool:
    principal = _principal(request)
    action = authz_action(request, view)
    outcome = authorize(conf.authz(), principal, action, resource, conf.context(request))
    if outcome.status != 200:
        raise AuthzDenied(outcome)
    return True


class AuthzPermission(BasePermission):
    """Checks each request with Authz. Put it in ``permission_classes``.

    - With no principal, the response is 401 ``{"error": "unauthenticated"}``.
    - When the view has ``get_authz_resource(request)``, ``has_permission`` checks that
      resource.
    - ``has_object_permission`` checks the object (``get_object()``), as the ``resource`` key
      of ``BENCHDOG_AUTHZ`` makes it, with the kind ``view.authz_kind``.

    The action is ``view.authz_action``, else the action of the viewset or the HTTP method
    (``read``, ``create``, ``update``, ``delete``). When the decision does not allow (also when
    the check fails), the response is 403 with the reason and the deciding policy.
    """

    def has_permission(self, request: Request, view: APIView) -> bool:
        _principal(request)
        get_resource = getattr(view, "get_authz_resource", None)
        if callable(get_resource):
            return _check(request, view, get_resource(request))
        return True

    def has_object_permission(self, request: Request, view: APIView, obj: Any) -> bool:
        kind = getattr(view, "authz_kind", None)
        if not isinstance(kind, str):
            raise ValueError("Benchdog Authz: set authz_kind on the view.")
        if not isinstance(obj, Model):
            raise ValueError("Benchdog Authz: the object of the view is not a Django model.")
        return _check(request, view, conf.resource(kind, obj))
