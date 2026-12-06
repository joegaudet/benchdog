from benchdog_authz import authorize, denied_body
from benchdog_authz.host_contract import authz_host_fixture


def body(user: str | None, action: str, invoice: str) -> object:
    f = authz_host_fixture()
    principal = f.principal(f"Bearer {user}" if user else None)
    outcome = authorize(f.authz, principal, action, f.invoice(invoice))
    if outcome.status == 200:
        return 200
    return denied_body(outcome)


def test_the_fixture_reads_the_bearer_header() -> None:
    f = authz_host_fixture()
    assert f.principal(None) is None
    assert f.principal("Bearer nobody") is None
    assert f.principal("Basic val") is None
    val = f.principal("Bearer val")
    assert val is not None
    assert val["id"] == "val"


def test_the_fixture_gives_the_contract_decisions() -> None:
    assert body(None, "read", "i1") == {"error": "unauthenticated"}
    assert body("val", "read", "i3") == 200
    assert body("olga", "read", "i2") == 200
    assert body("olga", "read", "i3") == {"error": "forbidden", "reason": "NO_MATCH"}
    assert body("amy", "approve", "i1") == {
        "error": "forbidden",
        "reason": "DENY",
        "policy": "rule:mfa-for-approve",
    }
    assert body("mia", "approve", "i1") == 200
    assert body("broken", "read", "i1") == {"error": "forbidden", "reason": "ERROR"}


def test_the_fixture_lists_with_a_plan() -> None:
    f = authz_host_fixture()
    for user, ids in [("val", ["i1", "i2", "i3"]), ("olga", ["i2"])]:
        principal = f.principal(f"Bearer {user}")
        assert principal is not None
        assert f.list(f.authz.scope(principal, "read", "invoice")) == ids
    assert f.invoice("i9") == {"kind": "invoice", "id": "i9", "attributes": {}}
