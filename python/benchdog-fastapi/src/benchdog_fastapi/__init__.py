"""Benchdog Authz for FastAPI: dependencies for the principal and the checks.

The flags are in ``benchdog_fastapi.flags``, the SQLAlchemy store in ``benchdog_fastapi.store``
and the SQLAlchemy filter of a query plan in ``benchdog_fastapi.query``. Authz for the JSON:API
routes of millwork-fastapi is in ``benchdog_fastapi.jsonapi``.

```python
app = FastAPI()
setup_authz(app, authz, principal=lambda request: principal_from_token(request))


@app.get("/invoices/{id}")
def show(id: str, decision: Annotated[Decision, Depends(require_can("read", invoice))]): ...
```

See https://joegaudet.com/benchdog/.
"""

import inspect
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated, TypeAlias

from benchdog_authz import (
    Authz,
    Context,
    Decision,
    Outcome,
    Principal,
    QueryPlan,
    Resource,
    authorize,
    denied_body,
)
from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

__all__ = [
    "AuthzDenied",
    "AuthzHost",
    "PrincipalFunction",
    "principal",
    "require_can",
    "require_principal",
    "scope",
    "setup_authz",
]

PrincipalFunction: TypeAlias = Callable[[Request], Principal | Awaitable[Principal | None] | None]
"""Gives the principal of a request, or ``None``. It can be ``async``."""


@dataclass(frozen=True)
class AuthzHost:
    """The Authz of an app, the principal of a request and the context of a request."""

    authz: Authz
    principal: PrincipalFunction
    context: Callable[[Request], Context] | None = None


class AuthzDenied(Exception):
    """A 401 or a 403. The handler of ``setup_authz`` gives the body of ``denied_body``."""

    def __init__(self, outcome: Outcome) -> None:
        super().__init__(outcome.status)
        self.outcome = outcome


async def _denied(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, AuthzDenied):
        raise exc
    return JSONResponse(denied_body(exc.outcome), status_code=exc.outcome.status)


def setup_authz(
    app: FastAPI,
    authz: Authz,
    *,
    principal: PrincipalFunction,
    context: Callable[[Request], Context] | None = None,
) -> AuthzHost:
    """Puts Authz on the app, and adds the handler of ``AuthzDenied``.

    ``principal`` gives the principal of a request (for example from a bearer token that the
    host checked with PyJWT), or ``None``. ``context`` gives the context of a check. A
    ``principal`` that does blocking I/O must be ``async``, or it stops the event loop.
    """
    host = AuthzHost(authz, principal, context)
    app.state.benchdog_authz = host
    app.add_exception_handler(AuthzDenied, _denied)
    return host


def _host(request: Request) -> AuthzHost:
    host = getattr(request.app.state, "benchdog_authz", None)
    if not isinstance(host, AuthzHost):
        raise RuntimeError("Benchdog Authz: call setup_authz(app, ...) first.")
    return host


def _context(host: AuthzHost, request: Request) -> Context:
    return host.context(request) if host.context is not None else {}


async def principal(request: Request) -> Principal | None:
    """A dependency: the principal of the request, or ``None``.

    FastAPI calls a dependency one time for each request, so the other dependencies share the
    principal.
    """
    found = _host(request).principal(request)
    if inspect.isawaitable(found):
        return await found
    return found


async def require_principal(
    found: Annotated[Principal | None, Depends(principal)],
) -> Principal:
    """A dependency: the principal of the request. With no principal, the response is 401."""
    if found is None:
        raise AuthzDenied(Outcome(401))
    return found


ResourceFunction: TypeAlias = Callable[..., Resource | Awaitable[Resource]]


def require_can(action: str, resource: ResourceFunction) -> Callable[..., Awaitable[Decision]]:
    """A dependency that checks ``action`` on a resource, and gives the decision.

    ``resource`` is a dependency too: FastAPI gives it the path parameters by their names, for
    example ``lambda id: invoice_resource(id)``. With no principal, the response is 401. When
    the decision does not allow (also when the check fails), the response is 403 with the
    reason and the deciding policy. The check runs in a thread, because the grant store can
    do blocking I/O.
    """

    async def dependency(
        request: Request,
        found: Annotated[Principal | None, Depends(principal)],
        target: Annotated[Resource, Depends(resource)],
    ) -> Decision:
        if found is None:
            raise AuthzDenied(Outcome(401))
        host = _host(request)
        outcome = await run_in_threadpool(
            authorize, host.authz, found, action, target, _context(host, request)
        )
        if outcome.status != 200 or outcome.decision is None:
            raise AuthzDenied(outcome)
        return outcome.decision

    return dependency


def scope(action: str, kind: str) -> Callable[..., Awaitable[QueryPlan]]:
    """A dependency: the plan of the resources of ``kind`` that the principal can ``action``.

    With no principal, the response is 401. Give the plan to an ORM filter, for example
    ``benchdog_fastapi.query.sql_filter``.
    """

    async def dependency(
        request: Request, found: Annotated[Principal, Depends(require_principal)]
    ) -> QueryPlan:
        host = _host(request)
        return await run_in_threadpool(
            host.authz.scope, found, action, kind, _context(host, request)
        )

    return dependency
