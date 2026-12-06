import pytest
from scripted import ScriptedTransport, Step

from benchdog_authz.directory import Auth0Directory, DirectoryError, auth0_directory

TOKEN: Step = {
    "method": "POST",
    "path": "/oauth/token",
    "body": {
        "grant_type": "client_credentials",
        "client_id": "cid",
        "client_secret": "sec",
        "audience": "https://acme.us.auth0.com/api/v2/",
    },
    "response": {"access_token": "mgmt", "expires_in": 86400},
}


class Setup:
    def __init__(self, steps: list[Step], now: list[float] | None = None) -> None:
        self.transport = ScriptedTransport([TOKEN, *steps])
        self.sent: list[tuple[str, str]] = []
        self.now = now or [1000.0]
        self.dir: Auth0Directory = auth0_directory(
            domain="acme.us.auth0.com",
            client_id="cid",
            client_secret="sec",
            connection="Username-Password-Authentication",
            transport=self.transport,
            send_invite=lambda email, link: self.sent.append((email, link)),
            clock=lambda: self.now[0],
        )


def test_lists_users_with_a_search_and_gets_one() -> None:
    s = Setup(
        [
            {
                "method": "GET",
                "path": "/api/v2/users?per_page=50&page=0&search_engine=v3&q=email%3A*ana*",
                "response": [
                    {"user_id": "auth0|1", "email": "ana@x.com", "name": "Ana", "blocked": False}
                ],
            },
            {
                "method": "GET",
                "path": "/api/v2/users/auth0%7C1",
                "response": {"user_id": "auth0|1", "email": "ana@x.com", "blocked": True},
            },
            {
                "method": "GET",
                "path": "/api/v2/users/auth0%7C9",
                "status": 404,
                "response": {"statusCode": 404},
            },
        ]
    )
    assert s.dir.list(query="ana") == {
        "users": [{"id": "auth0|1", "email": "ana@x.com", "name": "Ana", "blocked": False}]
    }
    assert s.dir.get("auth0|1") == {"id": "auth0|1", "email": "ana@x.com", "blocked": True}
    assert s.dir.get("auth0|9") is None
    s.transport.done()
    assert all(r.headers.get("authorization") == "Bearer mgmt" for r in s.transport.requests[1:])


def test_a_full_page_gives_the_next_cursor() -> None:
    s = Setup(
        [
            {
                "method": "GET",
                "path": "/api/v2/users?per_page=1&page=2&search_engine=v3",
                "response": [{"user_id": "auth0|1"}],
            }
        ]
    )
    assert s.dir.list(limit=1, cursor="2") == {"users": [{"id": "auth0|1"}], "next": "3"}
    s.transport.done()


def test_invites_blocks_unblocks_and_removes() -> None:
    s = Setup(
        [
            {"method": "POST", "path": "/api/v2/users", "response": {"user_id": "auth0|2"}},
            {
                "method": "POST",
                "path": "/api/v2/tickets/password-change",
                "body": {"user_id": "auth0|2"},
                "response": {"ticket": "https://t"},
            },
            {
                "method": "PATCH",
                "path": "/api/v2/users/auth0%7C2",
                "body": {"blocked": True},
                "response": {},
            },
            {
                "method": "PATCH",
                "path": "/api/v2/users/auth0%7C2",
                "body": {"blocked": False},
                "response": {},
            },
            {"method": "DELETE", "path": "/api/v2/users/auth0%7C2", "status": 204},
        ]
    )
    assert s.dir.invite("bo@x.com", name="Bo") == {"id": "auth0|2"}
    assert s.sent == [("bo@x.com", "https://t")]
    s.dir.block("auth0|2")
    s.dir.unblock("auth0|2")
    s.dir.remove("auth0|2")
    s.transport.done()
    made = s.transport.requests[1]
    assert made.body is not None
    body = made.body.decode("utf-8")
    assert '"connection": "Username-Password-Authentication"' in body
    assert '"name": "Bo"' in body
    assert '"email_verified": false' in body


def test_keeps_the_token_until_it_expires() -> None:
    now = [1000.0]
    s = Setup(
        [
            {"method": "DELETE", "path": "/api/v2/users/u1", "status": 204},
            {"method": "DELETE", "path": "/api/v2/users/u2", "status": 204},
            TOKEN,
            {"method": "DELETE", "path": "/api/v2/users/u3", "status": 204},
        ],
        now,
    )
    s.dir.remove("u1")
    now[0] += 86400 - 61
    s.dir.remove("u2")
    now[0] += 2
    s.dir.remove("u3")
    s.transport.done()


def test_sets_the_roles_adds_the_missing_ones_and_removes_the_others() -> None:
    s = Setup(
        [
            {
                "method": "GET",
                "path": "/api/v2/roles?per_page=100",
                "response": [{"id": "rol_v", "name": "viewer"}, {"id": "rol_a", "name": "admin"}],
            },
            {
                "method": "GET",
                "path": "/api/v2/users/auth0%7C1/roles",
                "response": [{"id": "rol_a", "name": "admin"}],
            },
            {
                "method": "DELETE",
                "path": "/api/v2/users/auth0%7C1/roles",
                "body": {"roles": ["rol_a"]},
                "status": 204,
            },
            {
                "method": "POST",
                "path": "/api/v2/users/auth0%7C1/roles",
                "body": {"roles": ["rol_v"]},
                "status": 204,
            },
        ]
    )
    s.dir.set_idp_roles("auth0|1", ["viewer"])
    s.transport.done()


def test_sets_the_roles_in_an_organization() -> None:
    s = Setup(
        [
            {
                "method": "GET",
                "path": "/api/v2/roles?per_page=100",
                "response": [{"id": "rol_v", "name": "viewer"}],
            },
            {
                "method": "GET",
                "path": "/api/v2/organizations/org_1/members/auth0%7C1/roles",
                "response": [],
            },
            {
                "method": "POST",
                "path": "/api/v2/organizations/org_1/members/auth0%7C1/roles",
                "body": {"roles": ["rol_v"]},
                "status": 204,
            },
        ]
    )
    s.dir.set_idp_roles("auth0|1", ["viewer"], tenant="org_1")
    s.transport.done()


def test_refuses_an_unknown_role_name() -> None:
    s = Setup([{"method": "GET", "path": "/api/v2/roles?per_page=100", "response": []}])
    with pytest.raises(DirectoryError, match="nope"):
        s.dir.set_idp_roles("auth0|1", ["nope"])


def test_an_error_status_raises() -> None:
    s = Setup([{"method": "GET", "path": "/api/v2/users/u1", "status": 500, "response": {}}])
    with pytest.raises(DirectoryError, match="Auth0: GET /users/u1 gave 500"):
        s.dir.get("u1")


def test_a_failed_token_request_raises() -> None:
    transport = ScriptedTransport([{**TOKEN, "status": 401, "response": {}}])
    adapter = auth0_directory(
        domain="https://acme.us.auth0.com/",
        client_id="cid",
        client_secret="sec",
        connection="db",
        transport=transport,
    )
    with pytest.raises(DirectoryError, match="token request gave 401"):
        adapter.get("u1")
