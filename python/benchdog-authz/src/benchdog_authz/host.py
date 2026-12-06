"""The check of a host adapter (A5): 401, 403 or 200."""

from dataclasses import dataclass
from typing import Literal

from .authz import Authz
from .types import Context, Decision, Principal, Resource


@dataclass(frozen=True)
class Outcome:
    """The result of a check in a host adapter.

    The status is 401 (no principal), 403 (denied) or 200. A 403 and a 200 have the decision.
    A 200 has the principal.
    """

    status: Literal[200, 401, 403]
    decision: Decision | None = None
    principal: Principal | None = None


def authorize(
    authz: Authz,
    principal: Principal | None,
    action: str,
    resource: Resource,
    context: Context | None = None,
) -> Outcome:
    """The check of a host adapter.

    With no principal, the status is 401. A decision that does not allow (also ``ERROR``) is
    403.
    """
    if principal is None:
        return Outcome(401)
    decision = authz.can(principal, action, resource, context)
    if decision["allow"]:
        return Outcome(200, decision, principal)
    return Outcome(403, decision)


def denied_body(outcome: Outcome) -> dict[str, str]:
    """The JSON body of a 401 or a 403. A 403 has the reason and the deciding policy."""
    if outcome.status == 401:
        return {"error": "unauthenticated"}
    if outcome.status == 200 or outcome.decision is None:
        raise ValueError("Authz: an outcome that allows has no denied body.")
    body = {"error": "forbidden", "reason": outcome.decision["reason"]}
    if "policy" in outcome.decision:
        body["policy"] = outcome.decision["policy"]
    return body
