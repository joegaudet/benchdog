from dataclasses import dataclass, field
from typing import Any

import pytest

from benchdog_authz.directory import DirectoryAdapter, firebase_directory


@dataclass
class Record:
    """A firebase_admin ``UserRecord`` with the attributes that the adapter reads."""

    uid: str
    email: str | None = None
    display_name: str | None = None
    disabled: bool = False
    custom_claims: dict[str, Any] | None = None


@dataclass
class Page:
    users: list[Record]
    next_page_token: str | None = None


class UserNotFoundError(Exception):
    """As in firebase_admin: the code of the error is ``NOT_FOUND``."""

    code = "NOT_FOUND"


@dataclass
class FakeAuth:
    """A firebase_admin ``auth`` in memory, with the functions that the adapter calls."""

    users: dict[str, Record] = field(default_factory=dict)
    links: list[str] = field(default_factory=list)
    pages: list[tuple[str | None, int]] = field(default_factory=list)

    def list_users(self, page_token: str | None = None, max_results: int = 1000) -> Page:
        self.pages.append((page_token, max_results))
        return Page(list(self.users.values()), "next1" if page_token is None else "")

    def get_user(self, uid: str) -> Record:
        if uid not in self.users:
            raise UserNotFoundError(uid)
        return self.users[uid]

    def create_user(self, **kwargs: Any) -> Record:
        record = Record(
            uid=f"uid{len(self.users) + 1}",
            email=kwargs["email"],
            display_name=kwargs.get("display_name"),
        )
        self.users[record.uid] = record
        return record

    def update_user(self, uid: str, **kwargs: Any) -> Record:
        record = self.users[uid]
        record.disabled = kwargs["disabled"]
        return record

    def delete_user(self, uid: str) -> None:
        del self.users[uid]

    def set_custom_user_claims(self, uid: str, custom_claims: dict[str, Any] | None) -> None:
        self.users[uid].custom_claims = custom_claims

    def generate_password_reset_link(self, email: str) -> str:
        self.links.append(email)
        return f"https://reset/{email}"


def fake_auth() -> FakeAuth:
    ana = Record("uid1", "ana@x.com", "Ana", custom_claims={"roles": ["editor", 7], "plan": "pro"})
    return FakeAuth({"uid1": ana, "uid0": Record("uid0", "zed@y.com")})


def test_lists_gets_invites_disables_enables_sets_roles_and_removes() -> None:
    auth = fake_auth()
    sent: list[tuple[str, str]] = []
    adapter: DirectoryAdapter = firebase_directory(
        auth=auth, send_invite=lambda e, link: sent.append((e, link))
    )
    assert adapter.list(query="ana", limit=10) == {
        "users": [
            {
                "id": "uid1",
                "email": "ana@x.com",
                "name": "Ana",
                "blocked": False,
                "roles": ["editor"],
            }
        ],
        "next": "next1",
    }
    assert adapter.list(cursor="next1") == {
        "users": [
            {
                "id": "uid1",
                "email": "ana@x.com",
                "name": "Ana",
                "blocked": False,
                "roles": ["editor"],
            },
            {"id": "uid0", "email": "zed@y.com", "blocked": False},
        ]
    }
    assert auth.pages == [(None, 10), ("next1", 50)]
    assert adapter.get("nope") is None
    assert adapter.invite("bo@x.com", name="Bo", roles=["viewer"]) == {"id": "uid3"}
    assert auth.links == ["bo@x.com"]
    assert sent == [("bo@x.com", "https://reset/bo@x.com")]
    assert auth.users["uid3"].display_name == "Bo"
    assert auth.users["uid3"].custom_claims == {"roles": ["viewer"]}
    adapter.block("uid1")
    assert auth.users["uid1"].disabled is True
    adapter.unblock("uid1")
    assert auth.users["uid1"].disabled is False
    adapter.set_idp_roles("uid1", ["admin"])
    assert auth.users["uid1"].custom_claims == {"roles": ["admin"], "plan": "pro"}
    adapter.remove("uid1")
    assert "uid1" not in auth.users


def test_uses_the_auth_of_the_tenant_to_invite_and_to_set_roles() -> None:
    auth = fake_auth()
    tenant_auth = FakeAuth()
    asked: list[str] = []

    def for_tenant(tenant: str) -> FakeAuth:
        asked.append(tenant)
        return tenant_auth

    adapter: DirectoryAdapter = firebase_directory(auth=auth, auth_for_tenant=for_tenant)
    assert adapter.invite("cy@x.com", tenant="t1") == {"id": "uid1"}
    assert tenant_auth.users["uid1"].email == "cy@x.com"
    assert tenant_auth.users["uid1"].custom_claims is None
    adapter.set_idp_roles("uid1", ["viewer"], tenant="t1")
    assert tenant_auth.users["uid1"].custom_claims == {"roles": ["viewer"]}
    assert asked == ["t1", "t1"]


def test_get_raises_an_error_that_is_not_a_missing_user() -> None:
    class Broken(FakeAuth):
        def get_user(self, uid: str) -> Record:
            raise RuntimeError("down")

    with pytest.raises(RuntimeError, match="down"):
        firebase_directory(auth=Broken()).get("uid1")
