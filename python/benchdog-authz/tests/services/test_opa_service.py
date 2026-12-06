"""The OPA engine against an OPA server (``BENCHDOG_TEST_OPA_URL``)."""

import os
import uuid
from typing import Any

import pytest
from engine_vectors import DECIDE, PLAN, check_decide, check_many_in_order, check_plan, names

from benchdog_authz import Policy, evaluate_plan
from benchdog_authz.engines.opa import OpaEngine, opa_engine

URL = os.environ.get("BENCHDOG_TEST_OPA_URL", "")
if not URL:
    raise RuntimeError("Set BENCHDOG_TEST_OPA_URL (see scripts/authz-services.sh).")

PRINCIPAL: Any = {"id": "u", "kind": "user", "roles": [], "attributes": {}}
RESOURCE: Any = {"kind": "x", "attributes": {}}


def package_name() -> str:
    """Each engine gets its own package, so the runs do not share rules."""
    return f"benchdog.authz.t{uuid.uuid4().hex}"


def engine_for(policy: Policy) -> OpaEngine:
    return opa_engine(policy, url=URL, package_name=package_name())


@pytest.fixture(scope="module")
def decide_engine() -> OpaEngine:
    return engine_for(DECIDE["policy"])


@pytest.fixture(scope="module")
def plan_engine() -> OpaEngine:
    return engine_for(PLAN["policy"])


@pytest.mark.parametrize("case", DECIDE["cases"], ids=names(DECIDE["cases"]))
def test_decide(decide_engine: OpaEngine, case: dict[str, Any]) -> None:
    check_decide(decide_engine, case, "opa")


def test_check_many_gives_the_same_decisions_in_order(decide_engine: OpaEngine) -> None:
    check_many_in_order(decide_engine, "opa")


@pytest.mark.parametrize("case", PLAN["cases"], ids=names(PLAN["cases"]))
def test_plan(plan_engine: OpaEngine, case: dict[str, Any]) -> None:
    check_plan(plan_engine, case, "opa")


def test_a_server_that_does_not_answer_raises() -> None:
    engine = opa_engine(
        {"roles": {}, "rules": []}, url="http://127.0.0.1:9", package_name=package_name()
    )
    with pytest.raises(RuntimeError, match="OPA"):
        engine.check(PRINCIPAL, "read", RESOURCE)


def test_the_engine_does_not_upload_the_module_when_upload_is_false() -> None:
    engine = opa_engine(
        {"roles": {}, "rules": []}, url=URL, package_name=package_name(), upload=False
    )
    with pytest.raises(RuntimeError, match="no decision"):
        engine.check(PRINCIPAL, "read", RESOURCE)


def test_a_plan_with_in_on_a_resource_list_and_a_negated_comparison() -> None:
    engine = engine_for(
        {
            "roles": {},
            "rules": [
                {
                    "name": "members",
                    "effect": "allow",
                    "permissions": ["team.read"],
                    "when": {
                        "in": [{"ref": "principal.id"}, {"ref": "resource.attributes.members"}]
                    },
                },
                {
                    "name": "small",
                    "effect": "deny",
                    "permissions": ["team.read"],
                    "when": {"not": {"gte": [{"ref": "resource.attributes.size"}, 2]}},
                },
            ],
        }
    )
    p: Any = {**PRINCIPAL, "id": "u1"}
    plan = engine.plan(p, "read", "team", {})
    teams: list[dict[str, Any]] = [
        {"id": "a", "members": ["u1"], "size": 3},
        {"id": "b", "members": ["u2"], "size": 3},
        {"id": "c", "members": ["u1"], "size": 1},
        {"id": "d", "members": "u1", "size": 3},
        {"id": "e", "members": ["u1"], "size": "3"},
    ]
    matches = [
        t["id"]
        for t in teams
        if evaluate_plan(
            plan,
            {
                "kind": "team",
                "id": t["id"],
                "attributes": {k: v for k, v in t.items() if k != "id"},
            },
        )
    ]
    assert matches == ["a"]
