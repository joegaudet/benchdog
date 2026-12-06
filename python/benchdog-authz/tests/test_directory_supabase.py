from typing import Any

from scripted import ScriptedTransport

from benchdog_authz.directory import DirectoryAdapter, supabase_directory

USER: dict[str, Any] = {
    "id": "u1",
    "email": "ana@x.com",
    "user_metadata": {"name": "Ana"},
    "app_metadata": {"roles": ["viewer"]},
    "banned_until": None,
}
BANNED: dict[str, Any] = {"id": "u2", "email": "bo@x.com", "banned_until": "2999-01-01T00:00:00Z"}


def test_lists_gets_invites_bans_unbans_sets_roles_and_removes() -> None:
    transport = ScriptedTransport(
        [
            {
                "method": "GET",
                "path": "/auth/v1/admin/users?page=1&per_page=50",
                "response": {"users": [USER, BANNED]},
            },
            {"method": "GET", "path": "/auth/v1/admin/users/u2", "response": BANNED},
            {
                "method": "POST",
                "path": "/auth/v1/invite",
                "body": {"email": "cy@x.com"},
                "response": {"id": "u3"},
            },
            {
                "method": "PUT",
                "path": "/auth/v1/admin/users/u3",
                "body": {"app_metadata": {"tenant": "acme", "roles": ["viewer"]}},
                "response": {},
            },
            {
                "method": "PUT",
                "path": "/auth/v1/admin/users/u1",
                "body": {"ban_duration": "876000h"},
                "response": {},
            },
            {
                "method": "PUT",
                "path": "/auth/v1/admin/users/u1",
                "body": {"ban_duration": "none"},
                "response": {},
            },
            {
                "method": "PUT",
                "path": "/auth/v1/admin/users/u1",
                "body": {"app_metadata": {"roles": ["admin"]}},
                "response": {},
            },
            {"method": "DELETE", "path": "/auth/v1/admin/users/u1", "response": {}},
        ]
    )
    adapter: DirectoryAdapter = supabase_directory(
        url="https://abc.supabase.co/", service_role_key="srk", transport=transport
    )
    assert adapter.list(query="ana") == {
        "users": [
            {"id": "u1", "email": "ana@x.com", "name": "Ana", "blocked": False, "roles": ["viewer"]}
        ]
    }
    found = adapter.get("u2")
    assert found is not None
    assert found.get("blocked") is True
    assert adapter.invite("cy@x.com", tenant="acme", roles=["viewer"]) == {"id": "u3"}
    adapter.block("u1")
    adapter.unblock("u1")
    adapter.set_idp_roles("u1", ["admin"])
    adapter.remove("u1")
    transport.done()
    assert transport.requests[0].headers["apikey"] == "srk"
    assert transport.requests[0].headers["authorization"] == "Bearer srk"


def test_a_full_page_gives_the_next_cursor_and_an_old_ban_is_not_a_block() -> None:
    old = {"id": "u4", "banned_until": "2000-01-01T00:00:00Z"}
    transport = ScriptedTransport(
        [
            {
                "method": "GET",
                "path": "/auth/v1/admin/users?page=2&per_page=1",
                "response": {"users": [old]},
            },
            {"method": "POST", "path": "/auth/v1/invite", "response": {"id": "u5"}},
        ]
    )
    adapter: DirectoryAdapter = supabase_directory(
        url="https://abc.supabase.co", service_role_key="srk", transport=transport
    )
    assert adapter.list(limit=1, cursor="2") == {
        "users": [{"id": "u4", "blocked": False}],
        "next": "3",
    }
    assert adapter.invite("ed@x.com") == {"id": "u5"}
    transport.done()
