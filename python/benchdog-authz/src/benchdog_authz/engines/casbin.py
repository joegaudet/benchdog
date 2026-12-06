"""The Casbin engine adapter (extra ``casbin``). It runs pycasbin in process (decision 7).

The default model has no domains. The core gives Casbin the effective roles for the tenant
(ADR 0104). Casbin matches the permission (``keyMatch``), the roles and the decision order (the
priority effect). The ABAC conditions run in the registered function ``bdWhen``, because a
Casbin expression cannot keep the "missing is null" rule of SPEC 11.3.
"""

import threading
from typing import TYPE_CHECKING, Final, Literal

from ..condition import eval_condition
from ..decide import DecisionRow, decision_for, pattern_matches, plan_from_rows
from ..types import (
    Check,
    Condition,
    Context,
    Decision,
    Policy,
    Principal,
    QueryPlan,
    Resource,
    Step,
)

if TYPE_CHECKING:
    from casbin import Enforcer

__all__ = ["DEFAULT_MODEL_TEXT", "CasbinEngine", "casbin_engine", "policy_rows"]

DEFAULT_MODEL_TEXT: Final = """
[request_definition]
r = sub, obj, perm, ctx

[policy_definition]
p = priority, sub, perm, eft

[policy_effect]
e = priority(p.eft) || deny

[matchers]
m = keyMatch(r.perm, p.perm) && bdSubject(r.sub, p.sub, r.perm) && \
bdWhen(p.sub, r.sub, r.obj, r.ctx)
"""
"""The default model (SPEC 11.5 in Casbin).

The policy rows are in decision order, and the priority effect lets the first matched row
decide. ``bdSubject`` reads the roles and the permissions of the principal at check time.
``bdWhen`` evaluates the ABAC condition of a rule.
"""


def policy_rows(policy: Policy) -> list[list[str]]:
    """The Casbin policy rows for a Benchdog policy.

    The order is: deny rules, then roles, then one row for the direct permissions, then allow
    rules. Each group is in sorted order (SPEC 11.5). The first column is the priority.
    """
    rows: list[list[str]] = []

    def rules(effect: Literal["allow", "deny"]) -> None:
        for r in sorted(
            (r for r in policy["rules"] if r["effect"] == effect), key=lambda r: r["name"]
        ):
            rows.extend([f"rule:{r['name']}", p, effect] for p in r["permissions"])

    rules("deny")
    for role in sorted(policy["roles"]):
        rows.extend([f"role:{role}", p, "allow"] for p in policy["roles"][role]["permissions"])
    rows.append(["permission", "*", "allow"])
    rules("allow")
    return [[f"{i:06d}", *row] for i, row in enumerate(rows)]


def _direct_permission(p: Principal, permission: str) -> str | None:
    """The first direct permission of the principal (in sorted order) that matches."""
    found = sorted(x for x in p.get("permissions", []) if pattern_matches(x, permission))
    return found[0] if found else None


class CasbinEngine:
    """The Casbin engine adapter. See the module docstring."""

    def __init__(self, policy: Policy, *, model: str | None = None) -> None:
        import casbin

        self._conditions: dict[str, Condition] = {
            f"rule:{r['name']}": r["when"] for r in policy["rules"]
        }
        self._enforcer: Enforcer = casbin.Enforcer(
            casbin.Enforcer.new_model(text=model or DEFAULT_MODEL_TEXT)
        )
        self._enforcer.add_function("bdSubject", self._subject)
        self._enforcer.add_function("bdWhen", self._when)
        # pycasbin keeps the rows in the order of the list. The rows are in priority order.
        self._enforcer.add_policies(policy_rows(policy))
        # A pycasbin enforcer is not safe for threads.
        self._lock = threading.Lock()

    @staticmethod
    def _subject(sub: Principal, psub: str, permission: str) -> bool:
        if psub.startswith("role:"):
            return psub[5:] in sub["roles"]
        if psub == "permission":
            return _direct_permission(sub, permission) is not None
        return True

    def _when(self, psub: str, sub: Principal, obj: Resource, ctx: Context) -> bool:
        when = self._conditions.get(psub)
        return when is None or eval_condition(
            when, {"principal": sub, "resource": obj, "context": ctx}
        )

    def check(
        self,
        principal: Principal,
        action: str,
        resource: Resource,
        context: Context | None = None,
    ) -> Decision:
        permission = f"{resource['kind']}.{action}"
        # The explain value is the one policy row that decided, or an empty list.
        with self._lock:
            _, row = self._enforcer.enforce_ex(principal, resource, permission, context or {})
        if not row:
            return decision_for(None)
        _, sub, _, eft = row
        allow = eft == "allow"
        step: Step
        if sub == "permission":
            step, name = "permission", _direct_permission(principal, permission) or ""
        elif sub.startswith("role:"):
            step, name = "role", sub[5:]
        else:
            step, name = ("allow" if allow else "deny"), sub[5:]
        return decision_for(DecisionRow(step, name, allow, True))

    def check_many(
        self, principal: Principal, checks: list[Check], context: Context | None = None
    ) -> list[Decision]:
        return [self.check(principal, c["action"], c["resource"], context) for c in checks]

    def plan(
        self, principal: Principal, action: str, kind: str, context: Context | None = None
    ) -> QueryPlan:
        """The plan comes from the filtered policy: the rows that match the permission and the
        subject, in priority order, with their conditions (SPEC 11.7)."""
        permission = f"{kind}.{action}"
        rows: list[DecisionRow] = []
        with self._lock:
            policy: list[list[str]] = self._enforcer.get_policy()
        for _, sub, pattern, eft in policy:
            if not pattern_matches(pattern, permission):
                continue
            if sub.startswith("role:") and sub[5:] not in principal["roles"]:
                continue
            if sub == "permission":
                name = _direct_permission(principal, permission)
                if name is not None:
                    rows.append(DecisionRow("permission", name, True, True))
                continue
            when: Condition = self._conditions.get(sub, True)
            step: Step = "allow" if eft == "allow" else "deny"
            if sub.startswith("role:"):
                step = "role"
            rows.append(DecisionRow(step, sub[5:], eft == "allow", when))
        return plan_from_rows(rows, principal, context)


def casbin_engine(policy: Policy, *, model: str | None = None) -> CasbinEngine:
    """Makes the Casbin engine for a policy.

    ``model`` is a Casbin model to use in place of the default. It must keep the request shape
    (``sub, obj, perm, ctx``) and the policy shape (``priority, sub, perm, eft``).
    """
    return CasbinEngine(policy, model=model)
