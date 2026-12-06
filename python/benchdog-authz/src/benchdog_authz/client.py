"""The decisions that the server sends with the page (A9). Front ends only read them."""

from typing import Any

from .authz import Authz
from .types import Check, Context, Principal


def decision_key(action: str, kind: str, id: str | None = None) -> str:
    """The key of a decision: ``action:kind`` or ``action:kind:id``."""
    return f"{action}:{kind}" if id is None else f"{action}:{kind}:{id}"


def decisions_for(
    authz: Authz,
    principal: Principal | None,
    checks: list[Check],
    context: Context | None = None,
) -> dict[str, Any]:
    """The decisions of the checks, for the page.

    A check with no resource id is a decision for the kind. The front end uses it for each id
    that has no decision of its own. The payload has ``principal`` (with no attributes, or
    ``None``) and ``decisions`` (each key to a bool).
    """
    if principal is None:
        return {"principal": None, "decisions": {}}
    got = authz.can_many(principal, checks, context)
    decisions = {
        decision_key(c["action"], c["resource"]["kind"], c["resource"].get("id")): d["allow"]
        for c, d in zip(checks, got, strict=True)
    }
    payload_principal: dict[str, Any] = {
        "id": principal["id"],
        "kind": principal["kind"],
        "roles": list(principal["roles"]),
    }
    if "tenant" in principal:
        payload_principal["tenant"] = principal["tenant"]
    return {"principal": payload_principal, "decisions": decisions}
