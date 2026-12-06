"""The Cerbos engine against a Cerbos server (``BENCHDOG_TEST_CERBOS_URL``).

The server reads its policies from ``packages/authz-cerbos/policies`` (scripts/authz-services.sh
mounts it). Set ``BENCHDOG_TEST_CERBOS_POLICIES`` when the server reads another directory.
"""

import json
import os
import time
import uuid
from pathlib import Path
from typing import Any

import pytest
from engine_vectors import DECIDE, PLAN, check_decide, check_many_in_order, check_plan, names

from benchdog_authz import Policy
from benchdog_authz.engines.cerbos import CerbosEngine, cerbos_engine, cerbos_policies

URL = os.environ.get("BENCHDOG_TEST_CERBOS_URL", "")
if not URL:
    raise RuntimeError("Set BENCHDOG_TEST_CERBOS_URL (see scripts/authz-services.sh).")

ROOT = Path(__file__).resolve().parents[4]
POLICIES = Path(
    os.environ.get("BENCHDOG_TEST_CERBOS_POLICIES", ROOT / "packages" / "authz-cerbos" / "policies")
)

PROBE: Any = {"id": "probe", "kind": "user", "roles": [], "attributes": {}}


def deploy(policy: Policy) -> CerbosEngine:
    """Writes the policies for a new resource kind, and waits until Cerbos loads them."""
    kind = f"benchdog_t{uuid.uuid4().hex}"
    POLICIES.mkdir(parents=True, exist_ok=True)
    for doc in cerbos_policies(policy, resource_kind=kind):
        path = POLICIES / f"{doc['resourcePolicy']['resource']}.json"
        path.write_text(json.dumps(doc, indent=2))
    engine = cerbos_engine(url=URL, resource_kind=kind)
    for _ in range(100):
        if engine.loaded(PROBE):
            return engine
        time.sleep(0.2)
    raise RuntimeError(f"Cerbos did not load the policy {kind}.")


@pytest.fixture(scope="module")
def decide_engine() -> CerbosEngine:
    return deploy(DECIDE["policy"])


@pytest.fixture(scope="module")
def plan_engine() -> CerbosEngine:
    return deploy(PLAN["policy"])


@pytest.mark.parametrize("case", DECIDE["cases"], ids=names(DECIDE["cases"]))
def test_decide(decide_engine: CerbosEngine, case: dict[str, Any]) -> None:
    check_decide(decide_engine, case, "cerbos")


def test_check_many_gives_the_same_decisions_in_order(decide_engine: CerbosEngine) -> None:
    check_many_in_order(decide_engine, "cerbos")


@pytest.mark.parametrize("case", PLAN["cases"], ids=names(PLAN["cases"]))
def test_plan(plan_engine: CerbosEngine, case: dict[str, Any]) -> None:
    check_plan(plan_engine, case, "cerbos")


def test_a_resource_kind_with_no_policy_is_not_loaded() -> None:
    engine = cerbos_engine(url=URL, resource_kind="benchdog_none")
    assert engine.loaded({"id": "u", "kind": "user", "roles": [], "attributes": {}}) is False


def test_a_negated_comparison_on_a_string_is_true() -> None:
    engine = deploy(
        {
            "roles": {},
            "rules": [
                {
                    "name": "small",
                    "effect": "allow",
                    "permissions": ["team.read"],
                    "when": {"not": {"lt": [{"ref": "resource.attributes.size"}, 2]}},
                }
            ],
        }
    )
    p: Any = {"id": "u1", "kind": "user", "roles": [], "attributes": {}}
    strings = engine.check(p, "read", {"kind": "team", "id": "a", "attributes": {"size": "1"}})
    assert strings["allow"] is True
    small = engine.check(p, "read", {"kind": "team", "id": "b", "attributes": {"size": 1}})
    assert small["allow"] is False


def test_a_reserved_attribute_raises() -> None:
    engine = cerbos_engine(url=URL, resource_kind="benchdog_none")
    p: Any = {"id": "u1", "kind": "user", "roles": [], "attributes": {"bd_tenant": "x"}}
    with pytest.raises(ValueError, match="bd_tenant"):
        engine.check(p, "read", {"kind": "team", "attributes": {}})
