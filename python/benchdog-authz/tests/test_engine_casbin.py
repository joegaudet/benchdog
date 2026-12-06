import subprocess
import sys
from typing import Any

import pytest
from engine_vectors import DECIDE, PLAN, check_decide, check_many_in_order, check_plan, names

from benchdog_authz.engines.casbin import (
    DEFAULT_MODEL_TEXT,
    CasbinEngine,
    casbin_engine,
    policy_rows,
)


@pytest.fixture(scope="module")
def decide_engine() -> CasbinEngine:
    return casbin_engine(DECIDE["policy"])


@pytest.fixture(scope="module")
def plan_engine() -> CasbinEngine:
    return casbin_engine(PLAN["policy"])


@pytest.mark.parametrize("case", DECIDE["cases"], ids=names(DECIDE["cases"]))
def test_decide(decide_engine: CasbinEngine, case: dict[str, Any]) -> None:
    check_decide(decide_engine, case, "casbin")


def test_check_many_gives_the_same_decisions_in_order(decide_engine: CasbinEngine) -> None:
    check_many_in_order(decide_engine, "casbin")


@pytest.mark.parametrize("case", PLAN["cases"], ids=names(PLAN["cases"]))
def test_plan(plan_engine: CasbinEngine, case: dict[str, Any]) -> None:
    check_plan(plan_engine, case, "casbin")


def test_the_default_model_has_a_priority_effect_and_the_benchdog_matcher() -> None:
    assert "e = priority(p.eft) || deny" in DEFAULT_MODEL_TEXT
    assert "keyMatch(r.perm, p.perm)" in DEFAULT_MODEL_TEXT


def test_the_rows_are_deny_rules_then_roles_then_the_permission_row_then_allow_rules() -> None:
    rows = policy_rows(
        {
            "roles": {"b": {"permissions": ["x.read"]}, "a": {"permissions": ["x.*"]}},
            "rules": [
                {"name": "z", "effect": "allow", "permissions": ["x.read"], "when": True},
                {"name": "y", "effect": "deny", "permissions": ["x.read"], "when": False},
            ],
        }
    )
    assert [r[1:4] for r in rows] == [
        ["rule:y", "x.read", "deny"],
        ["role:a", "x.*", "allow"],
        ["role:b", "x.read", "allow"],
        ["permission", "*", "allow"],
        ["rule:z", "x.read", "allow"],
    ]
    assert [r[0] for r in rows] == ["000000", "000001", "000002", "000003", "000004"]


def test_the_core_imports_no_engine_library() -> None:
    code = (
        "import sys, benchdog_authz, benchdog_authz.engines, benchdog_authz.engines.opa, "
        "benchdog_authz.engines.cerbos, benchdog_authz.engines.openfga; "
        "assert 'casbin' not in sys.modules, 'casbin'"
    )
    subprocess.run([sys.executable, "-c", code], check=True)
