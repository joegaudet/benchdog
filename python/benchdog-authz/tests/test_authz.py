import pytest

from benchdog_authz import (
    Check,
    Context,
    Decision,
    DecisionEvent,
    Grant,
    MemoryGrantStore,
    Outcome,
    Policy,
    Principal,
    QueryPlan,
    Resource,
    UnsupportedPlanError,
    authorize,
    create_authz,
    decision_key,
    decisions_for,
    denied_body,
    evaluate_plan,
    memory_engine,
    policy_with_store_roles,
    sampled_decisions,
)

POLICY: Policy = {
    "roles": {
        "viewer": {"permissions": ["invoice.read"]},
        "owner": {"permissions": ["invoice.*"]},
    },
    "rules": [
        {
            "name": "freeze",
            "effect": "deny",
            "permissions": ["invoice.void"],
            "when": {"eq": [{"ref": "context.freeze"}, True]},
        }
    ],
}

ANA: Principal = {
    "id": "ana",
    "kind": "user",
    "tenant": "acme",
    "roles": ["viewer"],
    "attributes": {},
}


def invoice(id: str, tenant: str | None = None) -> Resource:
    r: Resource = {"kind": "invoice", "id": id, "attributes": {}}
    if tenant is not None:
        r["tenant"] = tenant
    return r


def in_tenant(p: Principal, tenant: str) -> Principal:
    out = p.copy()
    out["tenant"] = tenant
    return out


def without_roles(p: Principal) -> Principal:
    out = p.copy()
    out["roles"] = []
    return out


class BrokenEngine:
    def check(
        self, principal: Principal, action: str, resource: Resource, context: Context | None = None
    ) -> Decision:
        raise RuntimeError("down")

    def check_many(
        self, principal: Principal, checks: list[Check], context: Context | None = None
    ) -> list[Decision]:
        raise RuntimeError("down")

    def plan(
        self, principal: Principal, action: str, kind: str, context: Context | None = None
    ) -> QueryPlan:
        raise RuntimeError("down")


class BrokenStore(MemoryGrantStore):
    def grants_for(self, subject: str) -> list[Grant]:
        raise RuntimeError("down")


def test_merges_claim_roles_with_store_grants_before_the_check() -> None:
    grants = MemoryGrantStore()
    grants.grant({"subject": "ana", "role": "owner", "resource": {"kind": "invoice", "id": "i1"}})
    authz = create_authz(memory_engine(POLICY), grants=grants)
    assert authz.can(ANA, "void", invoice("i1"))["allow"] is True
    assert authz.can(ANA, "void", invoice("i2"))["allow"] is False
    assert authz.can(ANA, "read", invoice("i2"))["allow"] is True


def test_uses_the_resource_tenant_and_claim_roles_do_not_reach_another_tenant() -> None:
    authz = create_authz(memory_engine(POLICY))
    assert authz.can(ANA, "read", invoice("i1", "globex")) == {
        "allow": False,
        "reason": "NO_MATCH",
    }


def test_a_store_deny_removes_a_claim_role() -> None:
    grants = MemoryGrantStore()
    grants.grant({"subject": "ana", "role": "viewer", "effect": "deny", "tenant": "acme"})
    authz = create_authz(memory_engine(POLICY), grants=grants)
    assert authz.can(ANA, "read", invoice("i1"))["allow"] is False


def test_fails_closed_with_error_when_the_engine_raises_and_reports_the_decision() -> None:
    seen: list[Decision] = []
    authz = create_authz(BrokenEngine(), on_decision=lambda e: seen.append(e.decision))
    assert authz.can(ANA, "read", invoice("i1")) == {"allow": False, "reason": "ERROR"}
    checks: list[Check] = [{"action": "read", "resource": invoice("i1")}]
    assert authz.can_many(ANA, checks) == [{"allow": False, "reason": "ERROR"}]
    assert seen == [{"allow": False, "reason": "ERROR"}] * 2


def test_fails_closed_with_error_when_the_store_raises() -> None:
    authz = create_authz(memory_engine(POLICY), grants=BrokenStore())
    assert authz.can(ANA, "read", invoice("i1")) == {"allow": False, "reason": "ERROR"}
    checks: list[Check] = [{"action": "read", "resource": invoice("i1")}]
    assert authz.can_many(ANA, checks) == [{"allow": False, "reason": "ERROR"}]


def test_can_many_keeps_the_order_of_the_checks() -> None:
    grants = MemoryGrantStore()
    grants.grant({"subject": "ana", "role": "owner", "resource": {"kind": "invoice", "id": "i2"}})
    authz = create_authz(memory_engine(POLICY), grants=grants)
    got = authz.can_many(
        ANA,
        [
            {"action": "void", "resource": invoice("i1")},
            {"action": "void", "resource": invoice("i2")},
            {"action": "read", "resource": invoice("i1")},
            {"action": "read", "resource": invoice("i3", "globex")},
        ],
    )
    assert [d["allow"] for d in got] == [False, True, True, False]


def test_explain_adds_a_trace() -> None:
    authz = create_authz(memory_engine(POLICY, explain=True))
    d = authz.can(ANA, "void", invoice("i1"), {"freeze": True})
    assert d["reason"] == "DENY"
    assert {"step": "deny", "name": "freeze", "matched": True} in d.get("trace", [])


def test_principal_for_gives_the_effective_roles() -> None:
    grants = MemoryGrantStore()
    grants.grant({"subject": "ana", "role": "owner", "tenant": "globex"})
    authz = create_authz(memory_engine(POLICY), grants=grants)
    assert authz.principal_for(ANA, {"tenant": "globex"})["roles"] == ["owner"]
    assert authz.principal_for(ANA, {"tenant": "acme"})["roles"] == ["viewer"]


ROWS = [invoice("i1", "acme"), invoice("i2", "globex"), invoice("i3"), invoice("i4", "globex")]


def test_scope_agrees_with_can_for_each_resource() -> None:
    grants = MemoryGrantStore()
    grants.grant({"subject": "ana", "role": "owner", "resource": {"kind": "invoice", "id": "i4"}})
    grants.grant(
        {
            "subject": "ana",
            "role": "viewer",
            "effect": "deny",
            "resource": {"kind": "invoice", "id": "i3"},
        }
    )
    grants.grant({"subject": "ana", "role": "owner", "tenant": "initech"})
    authz = create_authz(memory_engine(POLICY), grants=grants)
    rows = [*ROWS, invoice("i5", "initech"), invoice("i6", "other")]
    for principal in (ANA, without_roles(ANA), in_tenant(ANA, "globex")):
        for action in ("read", "void"):
            for context in ({}, {"freeze": True}):
                got = authz.scope(principal, action, "invoice", context)
                allowed = [r for r in rows if authz.can(principal, action, r, context)["allow"]]
                assert [r for r in rows if evaluate_plan(got, r)] == allowed


def test_scope_uses_tenant_grants_for_a_tenant_that_is_not_the_principal_tenant() -> None:
    store = MemoryGrantStore()
    store.grant({"subject": "ana", "role": "viewer", "tenant": "globex"})
    authz = create_authz(memory_engine(POLICY), grants=store)
    got = authz.scope(without_roles(ANA), "read", "invoice")
    assert [r.get("id") for r in ROWS if evaluate_plan(got, r)] == ["i2", "i4"]


def test_scope_for_a_principal_with_no_tenant() -> None:
    store = MemoryGrantStore()
    store.grant({"subject": "bo", "role": "owner", "tenant": "acme"})
    authz = create_authz(memory_engine(POLICY), grants=store)
    bo: Principal = {"id": "bo", "kind": "user", "roles": ["viewer"], "attributes": {}}
    for action in ("read", "void"):
        got = authz.scope(bo, action, "invoice")
        allowed = [r for r in ROWS if authz.can(bo, action, r)["allow"]]
        assert [r for r in ROWS if evaluate_plan(got, r)] == allowed


def test_a_principal_with_no_grants_gets_never() -> None:
    authz = create_authz(memory_engine(POLICY))
    assert authz.scope(without_roles(ANA), "read", "invoice") == "never"


def test_unsupported_plan_error_is_an_exception() -> None:
    with pytest.raises(UnsupportedPlanError):
        raise UnsupportedPlanError("x")


VAL: Principal = {"id": "val", "kind": "user", "roles": ["viewer"], "attributes": {}}
DOC: Resource = {"kind": "doc", "id": "d1", "attributes": {}}
DOC_POLICY: Policy = {"roles": {"viewer": {"permissions": ["doc.read"]}}, "rules": []}


def test_sampled_decisions_sends_the_denials_up_to_the_limit_for_each_second() -> None:
    sent: list[DecisionEvent] = []
    now = [0.0]
    hook = sampled_decisions(sent.append, denials_per_second=2, clock=lambda: now[0])
    authz = create_authz(memory_engine(DOC_POLICY), on_decision=hook)
    authz.can(VAL, "read", DOC)
    for _ in range(5):
        authz.can(VAL, "delete", DOC)
    assert [e.decision["reason"] for e in sent] == ["NO_MATCH", "NO_MATCH"]
    now[0] = 1.0
    authz.can(VAL, "delete", DOC)
    assert len(sent) == 3


def test_sampled_decisions_sends_all_the_allows_with_allow_rate_1() -> None:
    sent: list[DecisionEvent] = []
    hook = sampled_decisions(sent.append, allow_rate=1)
    create_authz(memory_engine(DOC_POLICY), on_decision=hook).can(VAL, "read", DOC)
    assert len(sent) == 1


class Span:
    def __init__(self, name: str, attributes: dict[str, str | int | float | bool]) -> None:
        self.name = name
        self.attributes = attributes
        self.ended = False

    def set_attribute(self, key: str, value: str | int | float | bool) -> None:
        self.attributes[key] = value

    def end(self) -> None:
        self.ended = True


class Tracer:
    def __init__(self) -> None:
        self.spans: list[Span] = []

    def start_span(
        self, name: str, *, attributes: dict[str, str | int | float | bool] | None = None
    ) -> Span:
        span = Span(name, dict(attributes or {}))
        self.spans.append(span)
        return span


def test_tracing_makes_one_span_for_each_check_with_the_decision() -> None:
    tracer = Tracer()
    create_authz(memory_engine(DOC_POLICY), tracer=tracer).can(VAL, "read", DOC)
    assert [(s.name, s.attributes, s.ended) for s in tracer.spans] == [
        (
            "benchdog.authz.check",
            {
                "benchdog.authz.action": "read",
                "benchdog.authz.resource.kind": "doc",
                "benchdog.authz.principal.kind": "user",
                "benchdog.authz.allow": True,
                "benchdog.authz.reason": "ALLOW",
                "benchdog.authz.policy": "role:viewer",
            },
            True,
        )
    ]


def test_a_store_role_takes_the_place_of_a_code_role() -> None:
    expected: Policy = {
        "roles": {"viewer": {"permissions": ["doc.*"]}, "ops": {"permissions": ["*"]}},
        "rules": [],
    }
    got = policy_with_store_roles(
        DOC_POLICY, {"viewer": {"permissions": ["doc.*"]}, "ops": {"permissions": ["*"]}}
    )
    assert got == expected


def test_decisions_for_gives_the_decisions_by_key_and_the_principal() -> None:
    policy: Policy = {
        "roles": {"viewer": {"permissions": ["invoice.read"]}},
        "rules": [
            {
                "name": "own",
                "effect": "allow",
                "permissions": ["invoice.void"],
                "when": {"eq": [{"ref": "resource.attributes.ownerId"}, {"ref": "principal.id"}]},
            }
        ],
    }
    authz = create_authz(memory_engine(policy))
    payload = decisions_for(
        authz,
        VAL,
        [
            {"action": "read", "resource": {"kind": "invoice", "attributes": {}}},
            {
                "action": "void",
                "resource": {"kind": "invoice", "id": "i1", "attributes": {"ownerId": "val"}},
            },
            {
                "action": "void",
                "resource": {"kind": "invoice", "id": "i2", "attributes": {"ownerId": "zed"}},
            },
        ],
    )
    assert payload == {
        "principal": {"id": "val", "kind": "user", "roles": ["viewer"]},
        "decisions": {"read:invoice": True, "void:invoice:i1": True, "void:invoice:i2": False},
    }
    assert decisions_for(authz, None, []) == {"principal": None, "decisions": {}}
    assert decision_key("read", "invoice", "i1") == "read:invoice:i1"


def test_authorize_gives_401_403_or_200() -> None:
    authz = create_authz(memory_engine(DOC_POLICY))
    assert authorize(authz, None, "read", DOC) == Outcome(401)
    ok = authorize(authz, VAL, "read", DOC)
    assert ok.status == 200
    assert ok.principal == VAL
    assert ok.decision is not None
    assert ok.decision["allow"] is True
    denied = authorize(authz, VAL, "delete", DOC)
    assert denied.status == 403
    assert denied.decision == {"allow": False, "reason": "NO_MATCH"}


def test_denied_body_has_the_error_and_for_a_403_the_reason_and_the_policy() -> None:
    assert denied_body(Outcome(401)) == {"error": "unauthenticated"}
    decision: Decision = {"allow": False, "reason": "DENY", "policy": "rule:x", "trace": []}
    assert denied_body(Outcome(403, decision)) == {
        "error": "forbidden",
        "reason": "DENY",
        "policy": "rule:x",
    }
    with pytest.raises(ValueError):
        denied_body(Outcome(200, {"allow": True, "reason": "ALLOW"}, VAL))
