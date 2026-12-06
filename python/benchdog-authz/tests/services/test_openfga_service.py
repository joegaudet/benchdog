"""The OpenFGA engine against an OpenFGA server (``BENCHDOG_TEST_OPENFGA_URL``)."""

import json
import os
import urllib.request
import uuid
from typing import Any

import pytest
from engine_vectors import DECIDE, PLAN, check_decide, check_many_in_order, check_plan, names

from benchdog_authz import Policy
from benchdog_authz.engines.openfga import OpenFgaEngine, openfga_engine, sync_openfga

URL = os.environ.get("BENCHDOG_TEST_OPENFGA_URL", "")
if not URL:
    raise RuntimeError("Set BENCHDOG_TEST_OPENFGA_URL (see scripts/authz-services.sh).")


def store() -> str:
    """Makes a new store."""
    request = urllib.request.Request(
        f"{URL}/stores",
        data=json.dumps({"name": f"benchdog-{uuid.uuid4()}"}).encode(),
        headers={"content-type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        return str(json.loads(response.read())["id"])


def engine_for(policy: Policy) -> OpenFgaEngine:
    store_id = store()
    result = sync_openfga(policy, url=URL, store_id=store_id)
    return openfga_engine(url=URL, store_id=store_id, model_id=result.model_id)


@pytest.fixture(scope="module")
def decide_engine() -> OpenFgaEngine:
    return engine_for(DECIDE["policy"])


@pytest.fixture(scope="module")
def plan_engine() -> OpenFgaEngine:
    return engine_for(PLAN["policy"])


@pytest.mark.parametrize("case", DECIDE["cases"], ids=names(DECIDE["cases"]))
def test_decide(decide_engine: OpenFgaEngine, case: dict[str, Any]) -> None:
    check_decide(decide_engine, case, "openfga", reports_policy=False)


def test_check_many_gives_the_same_decisions_in_order(decide_engine: OpenFgaEngine) -> None:
    check_many_in_order(decide_engine, "openfga")


@pytest.mark.parametrize("case", PLAN["cases"], ids=names(PLAN["cases"]))
def test_plan(plan_engine: OpenFgaEngine, case: dict[str, Any]) -> None:
    check_plan(plan_engine, case, "openfga")


def test_a_second_sync_writes_only_the_changes_and_deletes_the_old_tuples() -> None:
    store_id = store()
    p: Any = {"id": "u1", "kind": "user", "roles": ["viewer"], "attributes": {}}
    r: Any = {"kind": "invoice", "id": "i1", "attributes": {}}
    first = sync_openfga(
        {"roles": {"viewer": {"permissions": ["invoice.read"]}}, "rules": []},
        url=URL,
        store_id=store_id,
    )
    assert first.written > 0
    engine = openfga_engine(url=URL, store_id=store_id, model_id=first.model_id)
    assert engine.check(p, "read", r)["allow"] is True

    second = sync_openfga(
        {"roles": {"viewer": {"permissions": ["project.read"]}}, "rules": []},
        url=URL,
        store_id=store_id,
    )
    assert (second.written, second.deleted) == (1, 1)
    engine = openfga_engine(url=URL, store_id=store_id, model_id=second.model_id)
    assert engine.check(p, "read", r)["allow"] is False
