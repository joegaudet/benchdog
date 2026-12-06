import base64
import json
from dataclasses import dataclass
from typing import Any

from benchdog_authz.claims import map_auth0_claims, map_oidc_claims

from benchdog_django.authz import (
    allauth_claims,
    allauth_principal,
    id_token_claims,
    mozilla_oidc_claims,
    mozilla_oidc_principal,
)


@dataclass
class Account:
    """The shape of an allauth ``SocialAccount``."""

    provider: str
    uid: str
    extra_data: Any


def jwt(payload: Any) -> str:
    def part(x: Any) -> str:
        return base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=")

    return f"{part({'alg': 'RS256'})}.{part(payload)}.c2ln"


def test_allauth_claims_from_extra_data() -> None:
    assert allauth_claims(Account("google", "1", {"email": "a@b.c"})) == {
        "email": "a@b.c",
        "sub": "1",
    }
    assert allauth_claims(Account("auth0", "1", {"sub": "auth0|1"}))["sub"] == "auth0|1"
    assert allauth_claims(Account("x", "1", None)) == {"sub": "1"}


def test_allauth_claims_merge_the_id_token_and_the_userinfo() -> None:
    extra = {
        "id_token": {"sub": "u1", "groups": ["a"]},
        "userinfo": {"sub": "u1", "email": "a@b.c", "groups": ["b"]},
    }
    assert allauth_claims(Account("openid_connect", "u1", extra)) == {
        "sub": "u1",
        "email": "a@b.c",
        "groups": ["a"],
    }
    only_userinfo = {"userinfo": {"email": "a@b.c"}}
    assert allauth_claims(Account("openid_connect", "u2", only_userinfo)) == {
        "email": "a@b.c",
        "sub": "u2",
    }


def test_allauth_principal_maps_the_account_of_a_provider() -> None:
    accounts = [
        Account("google", "g1", {"email": "a@b.c"}),
        Account(
            "auth0",
            "auth0|1",
            {"sub": "auth0|1", "org_id": "acme", "https://benchdog.dev/roles": ["viewer"]},
        ),
    ]
    p = allauth_principal(accounts, provider="auth0", mapper=map_auth0_claims)
    assert p is not None
    assert (p["id"], p.get("tenant"), p["roles"]) == ("auth0|1", "acme", ["viewer"])
    first = allauth_principal(accounts)
    assert first is not None
    assert first["id"] == "g1"
    assert first["attributes"] == {"email": "a@b.c"}
    assert allauth_principal(accounts, provider="github") is None
    assert allauth_principal([]) is None


def test_id_token_claims_reads_the_payload() -> None:
    assert id_token_claims(jwt({"sub": "u1"})) == {"sub": "u1"}
    assert id_token_claims("a.b") is None
    assert id_token_claims("a.!!!.c") is None
    assert id_token_claims(jwt([1, 2])) is None
    assert id_token_claims("a." + base64.urlsafe_b64encode(b"not json").decode() + ".c") is None


def test_mozilla_oidc_reads_the_id_token_in_the_session() -> None:
    session = {
        "oidc_id_token": jwt({"sub": "u1", "realm_access": {"roles": ["approver"]}, "tid": "t1"})
    }
    assert mozilla_oidc_claims(session) == {
        "sub": "u1",
        "realm_access": {"roles": ["approver"]},
        "tid": "t1",
    }
    p = mozilla_oidc_principal(
        session,
        mapper=lambda c: map_oidc_claims(c, roles_claim="realm_access.roles", tenant_claim="tid"),
    )
    assert p == {
        "id": "u1",
        "kind": "user",
        "tenant": "t1",
        "roles": ["approver"],
        "permissions": [],
        "attributes": {},
    }
    assert mozilla_oidc_claims({}) is None
    assert mozilla_oidc_principal({"oidc_id_token": 5}) is None
