import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypeAlias

import pytest

from benchdog_authz import (
    Principal,
    claims,
    decide,
    effective_roles,
    evaluate_plan,
    memory_engine,
    plan,
)
from benchdog_authz import audit as authz_audit

SPEC = Path(__file__).resolve().parents[3] / "spec"


def read(name: str) -> Any:
    return json.loads((SPEC / "vectors" / "authz" / f"{name}.json").read_text())


DECIDE = read("decide")
PLAN = read("plan")
MERGE = read("merge")
CLAIMS = read("claims")
AUDIT = read("audit")


def names(cases: list[dict[str, Any]]) -> list[str]:
    return [c["name"] for c in cases]


@pytest.mark.parametrize("case", DECIDE["cases"], ids=names(DECIDE["cases"]))
def test_decide(case: dict[str, Any]) -> None:
    assert "memory" not in case.get("unsupported", [])
    engine = memory_engine(DECIDE["policy"])
    got = engine.check(case["principal"], case["action"], case["resource"], case["context"])
    assert got == case["expect"]


@pytest.mark.parametrize("case", DECIDE["cases"], ids=names(DECIDE["cases"]))
def test_decide_with_explain_gives_the_same_decision(case: dict[str, Any]) -> None:
    got = decide(
        DECIDE["policy"],
        case["principal"],
        case["action"],
        case["resource"],
        case["context"],
        explain=True,
    )
    trace = got.pop("trace")
    assert got == case["expect"]
    if "policy" in got:
        step, name = got["policy"].split(":", 1)
        assert any(s["matched"] and s["name"] == name for s in trace)
        assert step in ("rule", "role", "permission")


def test_check_many_gives_the_same_decisions_in_order() -> None:
    cases = [c for c in DECIDE["cases"] if not c["context"]]
    principal = cases[0]["principal"]
    same = [c for c in cases if c["principal"] == principal]
    got = memory_engine(DECIDE["policy"]).check_many(
        principal, [{"action": c["action"], "resource": c["resource"]} for c in same], {}
    )
    assert [d["allow"] for d in got] == [c["expect"]["allow"] for c in same]


@pytest.mark.parametrize("case", PLAN["cases"], ids=names(PLAN["cases"]))
def test_plan(case: dict[str, Any]) -> None:
    assert "memory" not in case.get("unsupported", [])
    got = memory_engine(PLAN["policy"]).plan(
        case["principal"], case["action"], case["kind"], case["context"]
    )
    if case["expect"]["plan"] != "condition":
        assert got == case["expect"]["plan"]
    else:
        assert isinstance(got, dict)
    matches = [r["id"] for r in case["resources"] if evaluate_plan(got, r)]
    assert matches == case["expect"]["matches"]


@pytest.mark.parametrize("case", PLAN["cases"], ids=names(PLAN["cases"]))
def test_plan_agrees_with_decide(case: dict[str, Any]) -> None:
    got = plan(PLAN["policy"], case["principal"], case["action"], case["kind"], case["context"])
    for r in case["resources"]:
        decision = decide(PLAN["policy"], case["principal"], case["action"], r, case["context"])
        assert evaluate_plan(got, r) == decision["allow"]


@pytest.mark.parametrize("case", MERGE["cases"], ids=names(MERGE["cases"]))
def test_merge(case: dict[str, Any]) -> None:
    got = effective_roles(case["principal"], case["claimRoles"], case["grants"], case["target"])
    assert got == case["roles"]


Mapper: TypeAlias = Callable[[dict[str, Any], dict[str, Any]], Principal]

# Each mapper takes the raw claims and the `config` of the case.
MAPPERS: dict[str, Mapper] = {
    "oidc": lambda c, config: claims.map_oidc_claims(
        c,
        roles_claim=config.get("rolesClaim"),
        tenant_claim=config.get("tenantClaim"),
        groups_claim=config.get("groupsClaim", "groups"),
    ),
    "auth0": lambda c, config: claims.map_auth0_claims(
        c, roles_claim=config.get("rolesClaim", claims.DEFAULT_AUTH0_ROLES_CLAIM)
    ),
    "clerk": lambda c, _: claims.map_clerk_claims(c),
    "workos": lambda c, _: claims.map_workos_claims(c),
    "supabase": lambda c, _: claims.map_supabase_claims(c),
    "firebase": lambda c, _: claims.map_firebase_claims(c),
}


@pytest.mark.parametrize("case", CLAIMS["cases"], ids=names(CLAIMS["cases"]))
def test_claims(case: dict[str, Any]) -> None:
    assert MAPPERS[case["idp"]](case["claims"], case.get("config", {})) == case["expect"]


NO_CONFIG = [c for c in CLAIMS["cases"] if not c.get("config")]


@pytest.mark.parametrize("case", NO_CONFIG, ids=names(NO_CONFIG))
def test_claims_with_the_default_mapper(case: dict[str, Any]) -> None:
    assert claims.MAPPERS[case["idp"]](case["claims"]) == case["expect"]


def test_a_token_with_no_subject_raises() -> None:
    for mapper in claims.MAPPERS.values():
        with pytest.raises(ValueError, match="no subject"):
            mapper({"iss": "https://idp.example.com"})


def test_each_idp_of_the_claims_vectors_has_cases_and_a_mapper() -> None:
    idps = {c["idp"] for c in CLAIMS["cases"]}
    assert idps == set(CLAIMS["idps"]) == set(claims.MAPPERS)


@pytest.mark.parametrize("entry", AUDIT["entries"], ids=names(AUDIT["entries"]))
def test_audit_entry(entry: dict[str, Any]) -> None:
    assert authz_audit.canonical_json(entry["entry"]) == entry["canonical"]
    assert authz_audit.hash_entry(entry["entry"]) == entry["hash"]


@pytest.mark.parametrize("chain", AUDIT["chains"], ids=names(AUDIT["chains"]))
def test_audit_chain(chain: dict[str, Any]) -> None:
    assert authz_audit.verify_chain(chain["entries"]) == chain["expect"]


def test_audit_genesis() -> None:
    assert AUDIT["genesis"] == authz_audit.GENESIS_HASH
