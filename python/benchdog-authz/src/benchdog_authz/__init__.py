"""Authz for Python hosts: RBAC and ABAC checks, query plans, grants and their audit.

See SPEC section 11 and https://ember-workbench.dev/benchdog/.
"""

from typing import Final

from . import audit, claims
from .authz import Authz, create_authz
from .cel import cel_condition
from .client import decision_key, decisions_for
from .condition import Scope, combine, eval_condition, json_equal, negate, partial
from .decide import (
    DecisionRow,
    decide,
    decision_for,
    decision_rows,
    evaluate_plan,
    from_plan,
    pattern_matches,
    plan,
    plan_from_rows,
    to_plan,
)
from .filter import FilterBuilder, FilterFields, FilterOp, build_filter
from .host import Outcome, authorize, denied_body
from .memory import MemoryEngine, MemoryGrantStore, memory_engine, same_grant
from .merge import Subject, claim_grants, effective_roles, in_scope
from .sinks import (
    DecisionEvent,
    SpanLike,
    TracerLike,
    policy_with_store_roles,
    sampled_decisions,
)
from .types import (
    AuthzStore,
    Check,
    Condition,
    Context,
    Decision,
    DirectoryAdapter,
    DirectoryPage,
    DirectoryUser,
    ExplainStep,
    Grant,
    GrantStore,
    InviteResult,
    Policy,
    PolicyEngine,
    Principal,
    QueryPlan,
    Resource,
    RoleDefinition,
    Rule,
    StoreAuditInput,
    Target,
    UnsupportedPlanError,
)

__all__ = [
    "AUTHZ_SPEC_VERSION",
    "Authz",
    "AuthzStore",
    "Check",
    "Condition",
    "Context",
    "Decision",
    "DecisionEvent",
    "DecisionRow",
    "DirectoryAdapter",
    "DirectoryPage",
    "DirectoryUser",
    "ExplainStep",
    "FilterBuilder",
    "FilterFields",
    "FilterOp",
    "Grant",
    "GrantStore",
    "InviteResult",
    "MemoryEngine",
    "MemoryGrantStore",
    "Outcome",
    "Policy",
    "PolicyEngine",
    "Principal",
    "QueryPlan",
    "Resource",
    "RoleDefinition",
    "Rule",
    "Scope",
    "SpanLike",
    "StoreAuditInput",
    "Subject",
    "Target",
    "TracerLike",
    "UnsupportedPlanError",
    "audit",
    "authorize",
    "build_filter",
    "cel_condition",
    "claim_grants",
    "claims",
    "combine",
    "create_authz",
    "decide",
    "decision_for",
    "decision_key",
    "decision_rows",
    "decisions_for",
    "denied_body",
    "effective_roles",
    "eval_condition",
    "evaluate_plan",
    "from_plan",
    "in_scope",
    "json_equal",
    "memory_engine",
    "negate",
    "partial",
    "pattern_matches",
    "plan",
    "plan_from_rows",
    "policy_with_store_roles",
    "same_grant",
    "sampled_decisions",
    "to_plan",
]

AUTHZ_SPEC_VERSION: Final = "1"
"""The version of SPEC section 11 that this package follows (``spec/AUTHZ_VERSION``).

The TypeScript and Ruby authz cores have the same constant. Each test suite checks it against
that file.
"""
