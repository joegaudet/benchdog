import json
from collections.abc import Iterator
from pathlib import Path

import pytest

from benchdog_authz import Grant, MemoryGrantStore, StoreAuditInput
from benchdog_authz.audit import verify_chain
from benchdog_authz.store_contract import AUTHZ_STORE_CONTRACT, AuthzStoreCase

SPEC = Path(__file__).resolve().parents[3] / "spec"


@pytest.mark.parametrize("case", AUTHZ_STORE_CONTRACT, ids=lambda case: case.__name__)
def test_memory_grant_store(case: AuthzStoreCase) -> None:
    case(MemoryGrantStore())


def clock(times: list[float]) -> Iterator[float]:
    yield from times


def test_the_store_writes_the_entries_of_the_audit_vectors() -> None:
    # 2026-12-03T10:00:00Z, 10:05:00Z and 11:00:00Z. The milliseconds go away.
    times = clock([1796292000.25, 1796292300.0, 1796295600.999])
    store = MemoryGrantStore(clock=lambda: next(times))
    joe: StoreAuditInput = {"actor": {"id": "user:42", "name": "Joe"}, "source": "dashboard"}
    store.put_role(
        "auditor",
        {"permissions": ["invoice.read", "audit.*"]},
        {**joe, "reason": "Auditors read invoices"},
    )
    grant: Grant = {"subject": "auth0|65f0", "role": "auditor", "tenant": "org_acme"}
    store.grant(grant, joe)
    store.revoke(
        grant,
        {
            "actor": {"id": "scim:workos"},
            "source": "external",
            "reason": "Directory sync: user left the group",
        },
    )
    vectors = json.loads((SPEC / "vectors" / "authz" / "audit.json").read_text())
    assert store.audit_log() == vectors["chains"][0]["entries"]


def test_a_change_with_no_audit_input_is_a_change_in_code() -> None:
    store = MemoryGrantStore(clock=lambda: 0.0)
    store.grant({"subject": "u1", "role": "viewer"})
    store.delete_role("missing")
    (entry,) = store.audit_log()
    assert entry["actor"] == {"id": "benchdog:code"}
    assert entry["source"] == "code"
    assert entry["at"] == "1970-01-01T00:00:00Z"
    assert "reason" not in entry
    assert verify_chain([entry]) == {"valid": True}


def test_the_store_gives_copies() -> None:
    store = MemoryGrantStore()
    store.grant({"subject": "u1", "role": "viewer"})
    store.grants_for("u1")[0]["role"] = "admin"
    store.list()[0]["role"] = "admin"
    store.audit_log()[0]["after"]["role"] = "admin"
    assert store.grants_for("u1") == [{"subject": "u1", "role": "viewer"}]
    assert store.audit_log()[0]["after"]["role"] == "viewer"
