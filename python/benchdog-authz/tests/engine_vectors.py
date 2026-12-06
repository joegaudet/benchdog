"""The ``decide`` and ``plan`` vectors for an engine adapter (as ``engineVectors`` in TS).

A case that names the engine in ``unsupported`` must raise. For a plan, the error must be
``UnsupportedPlanError``.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from benchdog_authz import PolicyEngine, UnsupportedPlanError, evaluate_plan

SPEC = Path(__file__).resolve().parents[3] / "spec"


def read(name: str) -> Any:
    return json.loads((SPEC / "vectors" / "authz" / f"{name}.json").read_text())


DECIDE: Any = read("decide")
PLAN: Any = read("plan")


def names(cases: list[dict[str, Any]]) -> list[str]:
    return [c["name"] for c in cases]


def check_decide(
    engine: PolicyEngine, case: dict[str, Any], name: str, *, reports_policy: bool = True
) -> None:
    """Checks one ``decide`` case."""
    args = (case["principal"], case["action"], case["resource"], case["context"])
    if name in case.get("unsupported", []):
        try:
            engine.check(*args)
        except Exception:
            return
        pytest.fail(f"{name} must raise for this case.")
    got = dict(engine.check(*args))
    got.pop("trace", None)
    if reports_policy:
        assert got == case["expect"]
    else:
        expect = case["expect"]
        assert (got["allow"], got["reason"]) == (expect["allow"], expect["reason"])


def check_many_in_order(engine: PolicyEngine, name: str) -> None:
    """``check_many`` gives the same decisions as the cases, in order."""
    cases = [
        c for c in DECIDE["cases"] if name not in c.get("unsupported", []) and not c["context"]
    ]
    principal = cases[0]["principal"]
    same = [c for c in cases if c["principal"] == principal]
    got = engine.check_many(
        principal, [{"action": c["action"], "resource": c["resource"]} for c in same], {}
    )
    assert [d["allow"] for d in got] == [c["expect"]["allow"] for c in same]


def check_plan(engine: PolicyEngine, case: dict[str, Any], name: str) -> None:
    """Checks one ``plan`` case."""
    args = (case["principal"], case["action"], case["kind"], case["context"])
    if name in case.get("unsupported", []):
        with pytest.raises(UnsupportedPlanError):
            engine.plan(*args)
        return
    got = engine.plan(*args)
    kind = got if isinstance(got, str) else "condition"
    if case["expect"]["plan"] != "condition":
        assert kind == case["expect"]["plan"]
    matches = [r["id"] for r in case["resources"] if evaluate_plan(got, r)]
    assert matches == case["expect"]["matches"]
