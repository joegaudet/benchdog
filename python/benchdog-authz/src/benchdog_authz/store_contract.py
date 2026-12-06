"""The authz store contract (``authzStoreContract`` in ``packages/authz-tests``), as plain cases
for pytest.

Each case takes a store with no data. Run each one against your store::

    @pytest.mark.parametrize("case", AUTHZ_STORE_CONTRACT, ids=lambda case: case.__name__)
    def test_store(case: AuthzStoreCase) -> None:
        case(MyStore())
"""

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

from .audit import verify_chain
from .types import AuthzStore, Grant, GrantResource, StoreAuditInput

BY: StoreAuditInput = {
    "actor": {"id": "user:1", "name": "Ana"},
    "source": "dashboard",
    "reason": "test",
}

AuthzStoreCase = Callable[[AuthzStore], None]


def _g(
    *,
    subject: str = "u1",
    role: str = "viewer",
    tenant: str | None = None,
    resource: GrantResource | None = None,
    deny: bool = False,
) -> Grant:
    grant: Grant = {"subject": subject, "role": role}
    if tenant is not None:
        grant["tenant"] = tenant
    if resource is not None:
        grant["resource"] = resource
    if deny:
        grant["effect"] = "deny"
    return grant


def keeps_grants_of_each_scope_and_gives_them_by_subject(store: AuthzStore) -> None:
    store.grant(_g(), BY)
    store.grant(_g(tenant="t1", role="admin"), BY)
    store.grant(_g(resource={"kind": "invoice", "id": "i1"}, deny=True), BY)
    store.grant(_g(subject="u2"), BY)
    got = store.grants_for("u1")
    assert len(got) == 3
    assert any(g["role"] == "admin" and g.get("tenant") == "t1" for g in got)
    assert any(
        g.get("effect") == "deny" and g.get("resource") == {"kind": "invoice", "id": "i1"}
        for g in got
    )
    assert len(store.list()) == 4


def does_not_keep_the_same_grant_twice_and_revokes_one_grant(store: AuthzStore) -> None:
    store.grant(_g(), BY)
    store.grant({**_g(), "effect": "allow"}, BY)
    store.grant(_g(tenant="t1"), BY)
    assert len(store.grants_for("u1")) == 2
    store.revoke(_g(), BY)
    got = store.grants_for("u1")
    assert len(got) == 1
    assert got[0].get("tenant") == "t1"


def keeps_changes_and_deletes_roles(store: AuthzStore) -> None:
    store.put_role("auditor", {"permissions": ["invoice.read"]}, BY)
    store.put_role(
        "auditor", {"permissions": ["invoice.read", "audit.*"], "description": "Reads"}, BY
    )
    store.put_role("ops", {"permissions": ["*"]}, BY)
    assert store.roles() == {
        "auditor": {"permissions": ["invoice.read", "audit.*"], "description": "Reads"},
        "ops": {"permissions": ["*"]},
    }
    store.delete_role("ops", BY)
    assert list(store.roles()) == ["auditor"]


def writes_one_audit_entry_for_each_change_in_a_valid_chain(store: AuthzStore) -> None:
    store.put_role("auditor", {"permissions": ["invoice.read"]}, BY)
    store.put_role("auditor", {"permissions": ["audit.*"]}, BY)
    store.grant(_g(role="auditor"), BY)
    store.grant(_g(role="auditor"), BY)
    store.revoke(_g(role="auditor"), BY)
    store.revoke(_g(role="auditor"), BY)
    store.delete_role("auditor", BY)
    log = store.audit_log()
    assert [e["action"] for e in log] == [
        "authz.role.create",
        "authz.role.update",
        "authz.grant.create",
        "authz.grant.delete",
        "authz.role.delete",
    ]
    assert all(e["environment"] == "authz" and e["actor"]["id"] == "user:1" for e in log)
    assert log[2]["after"] == {"subject": "u1", "role": "auditor", "effect": "allow"}
    assert log[1]["before"] == {"name": "auditor", "permissions": ["invoice.read"]}
    assert verify_chain(log) == {"valid": True}


def gives_a_gapless_valid_chain_under_concurrent_changes(store: AuthzStore) -> None:
    with ThreadPoolExecutor(max_workers=8) as pool:
        for future in [pool.submit(store.grant, _g(subject=f"c{i}"), BY) for i in range(8)]:
            future.result()
    log = store.audit_log()
    assert [e["seq"] for e in log] == [1, 2, 3, 4, 5, 6, 7, 8]
    assert verify_chain(log) == {"valid": True}
    assert len(store.list()) == 8


AUTHZ_STORE_CONTRACT: list[AuthzStoreCase] = [
    keeps_grants_of_each_scope_and_gives_them_by_subject,
    does_not_keep_the_same_grant_twice_and_revokes_one_grant,
    keeps_changes_and_deletes_roles,
    writes_one_audit_entry_for_each_change_in_a_valid_chain,
    gives_a_gapless_valid_chain_under_concurrent_changes,
]
"""The cases of the contract, in order."""
