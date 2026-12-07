"""Benchdog Authz for Flask: an extension and view decorators.

```python
app = Flask(__name__)
FlaskAuthz(app, authz, principal=lambda: principal_from_token(request))


@app.get("/invoices/<id>")
@authz_required("read", lambda id: invoice_resource(id))
def show(id): ...
```

See https://ember-workbench.dev/benchdog/.
"""

import functools
from collections.abc import Callable
from typing import ParamSpec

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
from flask import Flask, current_app, g, jsonify
from flask.typing import ResponseReturnValue

__all__ = [
    "FlaskAuthz",
    "authz_required",
    "decision_of",
    "denied",
    "principal_of",
    "principal_required",
    "scope",
]

EXTENSION = "benchdog_authz"
P = ParamSpec("P")


class FlaskAuthz:
    """The Flask extension. It keeps the Authz of the app and the functions of the host.

    ``principal`` gives the principal of the current request (read ``flask.request``), or
    ``None``. ``context`` gives the context of a check. Use ``init_app`` for an app factory.
    """

    def __init__(
        self,
        app: Flask | None = None,
        authz: Authz | None = None,
        *,
        principal: Callable[[], Principal | None],
        context: Callable[[], Context] | None = None,
    ) -> None:
        self.authz = authz
        self.principal = principal
        self.context = context
        if app is not None:
            self.init_app(app)

    def init_app(self, app: Flask, authz: Authz | None = None) -> None:
        if authz is not None:
            self.authz = authz
        if self.authz is None:
            raise ValueError("Benchdog Authz: give the Authz to FlaskAuthz or to init_app.")
        app.extensions[EXTENSION] = self


def _extension() -> FlaskAuthz:
    found = current_app.extensions.get(EXTENSION)
    if not isinstance(found, FlaskAuthz):
        raise RuntimeError("Benchdog Authz: add FlaskAuthz(app, ...) first.")
    return found


def _authz(ext: FlaskAuthz) -> Authz:
    if ext.authz is None:
        raise RuntimeError("Benchdog Authz: the extension has no Authz.")
    return ext.authz


def _context(ext: FlaskAuthz) -> Context:
    return ext.context() if ext.context is not None else {}


def principal_of() -> Principal | None:
    """The principal of the current request, or ``None``. ``flask.g`` keeps it, so the
    ``principal`` function runs one time for each request."""
    if "benchdog_principal" not in g:
        g.benchdog_principal = _extension().principal()
    found: Principal | None = g.benchdog_principal
    return found


def decision_of() -> Decision | None:
    """The decision of the ``authz_required`` check of this view, if there is one."""
    found: Decision | None = g.get("benchdog_decision")
    return found


def denied(outcome: Outcome) -> ResponseReturnValue:
    """The JSON response of a 401 or a 403 (``denied_body``)."""
    return jsonify(denied_body(outcome)), outcome.status


def scope(action: str, kind: str) -> QueryPlan:
    """The plan of the resources of ``kind`` that the principal can ``action``.

    With no principal, the plan is ``"never"``.
    """
    principal = principal_of()
    if principal is None:
        return "never"
    ext = _extension()
    return _authz(ext).scope(principal, action, kind, _context(ext))


def principal_required(
    view: Callable[P, ResponseReturnValue],
) -> Callable[P, ResponseReturnValue]:
    """Gives 401 ``{"error": "unauthenticated"}`` to a request with no principal."""

    @functools.wraps(view)
    def wrapper(*args: P.args, **kwargs: P.kwargs) -> ResponseReturnValue:
        if principal_of() is None:
            return denied(Outcome(401))
        return view(*args, **kwargs)

    return wrapper


def authz_required(
    action: str, resource: Callable[..., Resource]
) -> Callable[[Callable[P, ResponseReturnValue]], Callable[P, ResponseReturnValue]]:
    """Checks ``action`` on a resource before the view.

    ``resource`` gets the arguments of the view (the URL variables), for example
    ``lambda id: invoice_resource(id)``. With no principal, the response is 401. When the
    decision does not allow (also when the check fails), the response is 403 with the reason
    and the deciding policy. Else the view runs, and ``decision_of()`` gives the decision.
    """

    def decorator(view: Callable[P, ResponseReturnValue]) -> Callable[P, ResponseReturnValue]:
        @functools.wraps(view)
        def wrapper(*args: P.args, **kwargs: P.kwargs) -> ResponseReturnValue:
            principal = principal_of()
            if principal is None:
                return denied(Outcome(401))
            ext = _extension()
            target = resource(*args, **kwargs)
            outcome = authorize(_authz(ext), principal, action, target, _context(ext))
            if outcome.status != 200:
                return denied(outcome)
            g.benchdog_decision = outcome.decision
            return view(*args, **kwargs)

        return wrapper

    return decorator
