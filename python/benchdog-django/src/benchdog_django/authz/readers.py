"""Readers for the Django auth libraries (decision 9): ``django-allauth`` and
``mozilla-django-oidc``.

Benchdog does not do the login flow. These functions read the data that the library keeps
after the sign-in, and give it to a claim mapper of ``benchdog_authz.claims``. They do not
import the libraries.
"""

import base64
import binascii
import json
from collections.abc import Iterable, Mapping
from typing import Any, Protocol

from benchdog_authz import Principal
from benchdog_authz.claims import ClaimMapper, Claims, map_oidc_claims


class SocialAccountLike(Protocol):
    """The fields of an allauth ``SocialAccount`` that the reader uses."""

    @property
    def provider(self) -> str: ...

    @property
    def uid(self) -> str: ...

    @property
    def extra_data(self) -> Any: ...


def allauth_claims(account: SocialAccountLike) -> Claims:
    """The claims of an allauth ``SocialAccount``.

    ``extra_data`` has the claims. For the OpenID Connect provider, it can have the claims of
    the ID token in ``id_token`` and the user info in ``userinfo``: the reader merges them, and
    the ID token wins. When the claims have no ``sub``, the account ``uid`` is the subject.
    """
    extra = account.extra_data if isinstance(account.extra_data, dict) else {}
    id_token = extra.get("id_token")
    userinfo = extra.get("userinfo")
    if isinstance(id_token, dict) or isinstance(userinfo, dict):
        claims: Claims = {
            **(userinfo if isinstance(userinfo, dict) else {}),
            **(id_token if isinstance(id_token, dict) else {}),
        }
    else:
        claims = dict(extra)
    claims.setdefault("sub", account.uid)
    return claims


def allauth_principal(
    accounts: Iterable[SocialAccountLike],
    *,
    provider: str | None = None,
    mapper: ClaimMapper = map_oidc_claims,
) -> Principal | None:
    """The principal of the first social account (of ``provider``, when you give it).

    ```python
    from allauth.socialaccount.models import SocialAccount
    from benchdog_authz.claims import map_auth0_claims

    def principal(request):
        if not request.user.is_authenticated:
            return None
        accounts = SocialAccount.objects.filter(user=request.user)
        return allauth_principal(accounts, provider="auth0", mapper=map_auth0_claims)
    ```

    Gives ``None`` when there is no account.
    """
    for account in accounts:
        if provider is None or account.provider == provider:
            return mapper(allauth_claims(account))
    return None


MOZILLA_ID_TOKEN_KEY = "oidc_id_token"
"""The session key of the ID token, when ``OIDC_STORE_ID_TOKEN = True``."""


def id_token_claims(token: str) -> Claims | None:
    """The claims (the payload) of a JWT, with no check of the signature.

    Use it only for a token that the auth library checked, for example the token that
    ``mozilla-django-oidc`` keeps in the server-side session after the sign-in. Gives ``None``
    when the token is not a JWT with a JSON object as its payload.
    """
    parts = token.split(".")
    if len(parts) != 3:
        return None
    payload = parts[1] + "=" * (-len(parts[1]) % 4)
    try:
        claims = json.loads(base64.urlsafe_b64decode(payload))
    except (binascii.Error, ValueError):
        return None
    return claims if isinstance(claims, dict) else None


def mozilla_oidc_claims(session: Mapping[str, Any]) -> Claims | None:
    """The claims of the ID token in the session of ``mozilla-django-oidc``.

    Set ``OIDC_STORE_ID_TOKEN = True``. The library checks the token before it keeps it in the
    session. Gives ``None`` when the session has no token.
    """
    token = session.get(MOZILLA_ID_TOKEN_KEY)
    return id_token_claims(token) if isinstance(token, str) else None


def mozilla_oidc_principal(
    session: Mapping[str, Any], *, mapper: ClaimMapper = map_oidc_claims
) -> Principal | None:
    """The principal of the ID token in the session of ``mozilla-django-oidc``.

    ```python
    def principal(request):
        return mozilla_oidc_principal(
            request.session,
            mapper=lambda c: map_oidc_claims(c, roles_claim="realm_access.roles"),
        )
    ```
    """
    claims = mozilla_oidc_claims(session)
    return mapper(claims) if claims is not None else None
