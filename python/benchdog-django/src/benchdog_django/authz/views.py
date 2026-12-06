"""View decorators: 401 with no principal, 403 when Authz does not allow."""

import functools
from collections.abc import Callable
from dataclasses import dataclass
from typing import Concatenate, ParamSpec, TypeVar
from weakref import WeakKeyDictionary

from benchdog_authz import Decision, Outcome, Principal, QueryPlan, Resource, authorize, denied_body
from django.http import HttpRequest, JsonResponse
from django.http.response import HttpResponseBase

from . import conf

P = ParamSpec("P")
R = TypeVar("R", bound=HttpRequest)


@dataclass
class _State:
    principal: Principal | None
    decision: Decision | None = None


_STATES: "WeakKeyDictionary[HttpRequest, _State]" = WeakKeyDictionary()


def _state(request: HttpRequest) -> _State:
    found = _STATES.get(request)
    if found is None:
        found = _State(conf.principal(request))
        _STATES[request] = found
    return found


def principal_of(request: HttpRequest) -> Principal | None:
    """The principal of the request (the ``principal`` key of ``BENCHDOG_AUTHZ``), or ``None``.

    The request keeps the principal, so the setting runs one time for each request.
    """
    return _state(request).principal


def decision_of(request: HttpRequest) -> Decision | None:
    """The decision of the ``authz_required`` check of this view, if there is one."""
    return _state(request).decision


def scope(request: HttpRequest, action: str, kind: str) -> QueryPlan:
    """The plan of the resources of ``kind`` that the principal can ``action``.

    With no principal, the plan is ``"never"``. Use :func:`benchdog_django.authz.q_filter` to
    make a ``Q`` from the plan.
    """
    principal = principal_of(request)
    if principal is None:
        return "never"
    return conf.authz().scope(principal, action, kind, conf.context(request))


def denied(outcome: Outcome) -> JsonResponse:
    """The JSON response of a 401 or a 403 (``denied_body``)."""
    return JsonResponse(denied_body(outcome), status=outcome.status)


ViewFunction = Callable[Concatenate[R, P], HttpResponseBase]


def principal_required(view: ViewFunction[R, P]) -> ViewFunction[R, P]:
    """Gives 401 ``{"error": "unauthenticated"}`` to a request with no principal."""

    @functools.wraps(view)
    def wrapper(request: R, /, *args: P.args, **kwargs: P.kwargs) -> HttpResponseBase:
        if principal_of(request) is None:
            return denied(Outcome(401))
        return view(request, *args, **kwargs)

    return wrapper


def authz_required(
    action: str, resource: Callable[..., Resource]
) -> Callable[[ViewFunction[R, P]], ViewFunction[R, P]]:
    """Checks ``action`` on a resource before the view.

    ``resource`` gets the request and the arguments of the view, for example
    ``lambda request, id: invoice_resource(id)``. With no principal, the response is 401. When
    the decision does not allow (also when the check fails), the response is 403 with the
    reason and the deciding policy. Else the view runs, and ``decision_of(request)`` gives the
    decision.
    """

    def decorator(view: ViewFunction[R, P]) -> ViewFunction[R, P]:
        @functools.wraps(view)
        def wrapper(request: R, /, *args: P.args, **kwargs: P.kwargs) -> HttpResponseBase:
            state = _state(request)
            if state.principal is None:
                return denied(Outcome(401))
            target = resource(request, *args, **kwargs)
            outcome = authorize(
                conf.authz(), state.principal, action, target, conf.context(request)
            )
            if outcome.status != 200:
                return denied(outcome)
            state.decision = outcome.decision
            return view(request, *args, **kwargs)

        return wrapper

    return decorator
