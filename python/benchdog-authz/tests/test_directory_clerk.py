from typing import Any

import pytest
from scripted import ScriptedTransport

from benchdog_authz.directory import DirectoryAdapter, DirectoryError, clerk_directory

USER: dict[str, Any] = {
    "id": "user_1",
    "first_name": "Ana",
    "last_name": "Li",
    "banned": False,
    "primary_email_address_id": "e1",
    "email_addresses": [{"id": "e1", "email_address": "ana@x.com"}],
}


def test_lists_and_gets_users() -> None:
    transport = ScriptedTransport(
        [
            {"method": "GET", "path": "/v1/users?limit=50&offset=0&query=ana", "response": [USER]},
            {"method": "GET", "path": "/v1/users/user_1", "response": {**USER, "banned": True}},
            {"method": "GET", "path": "/v1/users/user_9", "status": 404, "response": {}},
            {
                "method": "GET",
                "path": "/v1/users?limit=1&offset=3",
                "response": [{"id": "user_2", "first_name": None}],
            },
        ]
    )
    adapter: DirectoryAdapter = clerk_directory(secret_key="sk_test", transport=transport)
    assert adapter.list(query="ana") == {
        "users": [{"id": "user_1", "email": "ana@x.com", "name": "Ana Li", "blocked": False}]
    }
    found = adapter.get("user_1")
    assert found is not None
    assert found.get("blocked") is True
    assert adapter.get("user_9") is None
    assert adapter.list(limit=1, cursor="3") == {"users": [{"id": "user_2"}], "next": "4"}
    transport.done()
    assert transport.requests[0].headers["authorization"] == "Bearer sk_test"


def test_invites_bans_unbans_sets_the_org_role_and_removes() -> None:
    transport = ScriptedTransport(
        [
            {
                "method": "POST",
                "path": "/v1/invitations",
                "body": {"email_address": "bo@x.com"},
                "response": {"id": "inv_1"},
            },
            {
                "method": "POST",
                "path": "/v1/organizations/org_1/invitations",
                "body": {"email_address": "cy@x.com", "role": "org:admin"},
                "response": {"id": "orginv_1"},
            },
            {
                "method": "POST",
                "path": "/v1/organizations/org_1/invitations",
                "body": {"email_address": "di@x.com", "role": "org:member"},
                "response": {"id": "orginv_2"},
            },
            {"method": "POST", "path": "/v1/users/user_1/ban", "response": USER},
            {"method": "POST", "path": "/v1/users/user_1/unban", "response": USER},
            {
                "method": "PATCH",
                "path": "/v1/organizations/org_1/memberships/user_1",
                "body": {"role": "org:viewer"},
                "response": {},
            },
            {"method": "DELETE", "path": "/v1/users/user_1", "response": {"deleted": True}},
        ]
    )
    adapter: DirectoryAdapter = clerk_directory(secret_key="sk_test", transport=transport)
    assert adapter.invite("bo@x.com") == {}
    adapter.invite("cy@x.com", tenant="org_1", roles=["admin"])
    adapter.invite("di@x.com", tenant="org_1")
    adapter.block("user_1")
    adapter.unblock("user_1")
    adapter.set_idp_roles("user_1", ["org:viewer"], tenant="org_1")
    adapter.remove("user_1")
    transport.done()


def test_needs_an_organization_for_roles_and_one_role_for_each_membership() -> None:
    adapter: DirectoryAdapter = clerk_directory(
        secret_key="sk_test", transport=ScriptedTransport([])
    )
    with pytest.raises(DirectoryError, match="organization"):
        adapter.set_idp_roles("user_1", ["viewer"])
    with pytest.raises(DirectoryError, match="one role"):
        adapter.set_idp_roles("user_1", ["a", "b"], tenant="org_1")
