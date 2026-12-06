"""The reference engine and an authz store in memory."""

import copy
import threading
import time
from collections.abc import Callable
from typing import Any

from .audit import CODE_AUDIT, AuthzAuditAction, grant_record, next_entry, role_record
from .condition import json_equal
from .decide import decide, plan
from .types import (
    Check,
    Context,
    Decision,
    Grant,
    Policy,
    Principal,
    QueryPlan,
    Resource,
    RoleDefinition,
    StoreAuditInput,
)


class MemoryEngine:
    """The reference engine: SPEC 11.5 and 11.7 in process, with no engine library.

    Use it in tests, or when a host does not need Casbin, Cerbos, OPA or OpenFGA.
    """

    def __init__(self, policy: Policy, *, explain: bool = False) -> None:
        self.policy = policy
        self.explain = explain

    def check(
        self,
        principal: Principal,
        action: str,
        resource: Resource,
        context: Context | None = None,
    ) -> Decision:
        return decide(self.policy, principal, action, resource, context, explain=self.explain)

    def check_many(
        self, principal: Principal, checks: list[Check], context: Context | None = None
    ) -> list[Decision]:
        return [self.check(principal, c["action"], c["resource"], context) for c in checks]

    def plan(
        self, principal: Principal, action: str, kind: str, context: Context | None = None
    ) -> QueryPlan:
        return plan(self.policy, principal, action, kind, context)


def memory_engine(policy: Policy, *, explain: bool = False) -> MemoryEngine:
    """Makes the reference engine for a policy. With ``explain``, each decision has a trace."""
    return MemoryEngine(policy, explain=explain)


def same_grant(a: Grant, b: Grant) -> bool:
    """Two grants are the same when all their fields are equal. The effect defaults to allow."""
    return json_equal(grant_record(a), grant_record(b))


class MemoryGrantStore:
    """An authz store in memory: grants, roles and the audit chain (SPEC 11.10).

    A lock makes the changes run one after the other. Thus two changes cannot get the same
    audit ``seq``. ``clock`` gives the time in seconds since the epoch.
    """

    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._grants: list[Grant] = []
        self._roles: dict[str, RoleDefinition] = {}
        self._log: list[dict[str, Any]] = []
        self._clock = clock
        self._lock = threading.Lock()

    def _audit(
        self,
        action: AuthzAuditAction,
        before: dict[str, Any] | None,
        after: dict[str, Any] | None,
        audit: StoreAuditInput | None,
    ) -> None:
        last = self._log[-1] if self._log else None
        self._log.append(
            next_entry(last, action, before, after, audit or CODE_AUDIT, self._clock())
        )

    def grants_for(self, subject: str) -> list[Grant]:
        with self._lock:
            return copy.deepcopy([g for g in self._grants if g["subject"] == subject])

    def grant(self, grant: Grant, audit: StoreAuditInput | None = None) -> None:
        """Adds a grant. A grant that the store has already gives no change and no entry."""
        with self._lock:
            if any(same_grant(g, grant) for g in self._grants):
                return
            self._grants.append(copy.deepcopy(grant))
            self._audit("authz.grant.create", None, grant_record(grant), audit)

    def revoke(self, grant: Grant, audit: StoreAuditInput | None = None) -> None:
        """Removes a grant. A grant that the store does not have gives no entry."""
        with self._lock:
            kept = [g for g in self._grants if not same_grant(g, grant)]
            if len(kept) == len(self._grants):
                return
            self._grants = kept
            self._audit("authz.grant.delete", grant_record(grant), None, audit)

    def roles(self) -> dict[str, RoleDefinition]:
        with self._lock:
            return copy.deepcopy(self._roles)

    def put_role(
        self, name: str, role: RoleDefinition, audit: StoreAuditInput | None = None
    ) -> None:
        """Adds a role, or changes the role with this name."""
        with self._lock:
            old = self._roles.get(name)
            self._roles[name] = copy.deepcopy(role)
            self._audit(
                "authz.role.update" if old else "authz.role.create",
                role_record(name, old) if old else None,
                role_record(name, role),
                audit,
            )

    def delete_role(self, name: str, audit: StoreAuditInput | None = None) -> None:
        """Deletes a role. A role that the store does not have gives no entry."""
        with self._lock:
            old = self._roles.pop(name, None)
            if old is None:
                return
            self._audit("authz.role.delete", role_record(name, old), None, audit)

    def audit_log(self) -> list[dict[str, Any]]:
        """The authz audit entries, oldest first."""
        with self._lock:
            return copy.deepcopy(self._log)

    # The last method: in the class body, the name "list" is this method after this line.
    def list(self) -> list[Grant]:
        with self._lock:
            return copy.deepcopy(self._grants)
