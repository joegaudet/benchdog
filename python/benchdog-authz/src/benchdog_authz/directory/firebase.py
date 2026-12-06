"""Firebase Authentication (firebase_admin) as a directory (decision 12).

The adapter takes the ``auth`` module of firebase_admin, or a ``TenantAwareAuth``, as a
structural type. Thus the package does not depend on firebase_admin. The roles are the
``roles`` custom claim. The Firebase claim mapper reads it.
"""

from collections.abc import Callable, Sequence
from typing import Any, Protocol

from ..types import DirectoryPage, DirectoryUser, InviteResult


class FirebaseUserRecord(Protocol):
    """The part of a firebase_admin ``UserRecord`` that the adapter reads."""

    @property
    def uid(self) -> str: ...

    @property
    def email(self) -> str | None: ...

    @property
    def display_name(self) -> str | None: ...

    @property
    def disabled(self) -> bool: ...

    @property
    def custom_claims(self) -> dict[str, Any] | None: ...


class FirebaseUserPage(Protocol):
    """The part of a firebase_admin ``ListUsersPage`` that the adapter reads."""

    @property
    def users(self) -> Sequence[FirebaseUserRecord]: ...

    @property
    def next_page_token(self) -> str | None: ...


class FirebaseAuth(Protocol):
    """The functions of ``firebase_admin.auth`` (or of a ``TenantAwareAuth``) that it calls."""

    def list_users(
        self, page_token: str | None = None, max_results: int = 1000
    ) -> FirebaseUserPage: ...

    def get_user(self, uid: str) -> FirebaseUserRecord: ...

    def create_user(self, **kwargs: Any) -> FirebaseUserRecord: ...

    def update_user(self, uid: str, **kwargs: Any) -> FirebaseUserRecord: ...

    def delete_user(self, uid: str) -> None: ...

    def set_custom_user_claims(self, uid: str, custom_claims: dict[str, Any] | None) -> None: ...

    def generate_password_reset_link(self, email: str) -> str: ...


def _user(u: FirebaseUserRecord) -> DirectoryUser:
    user: DirectoryUser = {"id": u.uid}
    if u.email:
        user["email"] = u.email
    if u.display_name:
        user["name"] = u.display_name
    user["blocked"] = u.disabled
    roles = (u.custom_claims or {}).get("roles")
    if isinstance(roles, list):
        user["roles"] = [r for r in roles if isinstance(r, str)]
    return user


def _not_found(error: Exception) -> bool:
    """firebase_admin raises ``UserNotFoundError``. Its code is ``NOT_FOUND``."""
    return getattr(error, "code", None) == "NOT_FOUND"


class FirebaseDirectory:
    """Firebase Authentication as a directory. Make it with ``firebase_directory``."""

    def __init__(
        self,
        *,
        auth: FirebaseAuth,
        auth_for_tenant: Callable[[str], FirebaseAuth] | None = None,
        send_invite: Callable[[str, str], None] | None = None,
    ) -> None:
        self._auth = auth
        self._auth_for_tenant = auth_for_tenant
        self._send_invite = send_invite

    def _auth_of(self, tenant: str | None) -> FirebaseAuth:
        if tenant and self._auth_for_tenant is not None:
            return self._auth_for_tenant(tenant)
        return self._auth

    def get(self, id: str) -> DirectoryUser | None:
        try:
            return _user(self._auth.get_user(id))
        except Exception as error:
            if _not_found(error):
                return None
            raise

    def invite(
        self,
        email: str,
        name: str | None = None,
        tenant: str | None = None,
        roles: list[str] | None = None,
    ) -> InviteResult:
        """Makes the user and a password reset link, then sends the link.

        With ``tenant`` and ``auth_for_tenant``, the user goes in the tenant.
        """
        auth = self._auth_of(tenant)
        props: dict[str, Any] = {"email": email}
        if name:
            props["display_name"] = name
        made = auth.create_user(**props)
        if roles is not None:
            auth.set_custom_user_claims(made.uid, {"roles": roles})
        link = auth.generate_password_reset_link(email)
        if self._send_invite is not None:
            self._send_invite(email, link)
        return {"id": made.uid}

    def block(self, id: str) -> None:
        self._auth.update_user(id, disabled=True)

    def unblock(self, id: str) -> None:
        self._auth.update_user(id, disabled=False)

    def remove(self, id: str) -> None:
        self._auth.delete_user(id)

    def set_idp_roles(self, id: str, roles: list[str], tenant: str | None = None) -> None:
        """Sets the ``roles`` custom claim. The other custom claims stay."""
        auth = self._auth_of(tenant)
        current = auth.get_user(id).custom_claims or {}
        auth.set_custom_user_claims(id, {**current, "roles": roles})

    # The last method: in the class body, the name "list" is this method after this line.
    def list(
        self, query: str | None = None, limit: int | None = None, cursor: str | None = None
    ) -> DirectoryPage:
        """Gives one page of users. The cursor is the Firebase page token.

        Firebase has no search: the filter on the email runs on the one page.
        """
        page = self._auth.list_users(page_token=cursor, max_results=50 if limit is None else limit)
        found = [u for u in page.users if not query or query in (u.email or "")]
        result: DirectoryPage = {"users": [_user(u) for u in found]}
        if page.next_page_token:
            result["next"] = page.next_page_token
        return result


def firebase_directory(
    *,
    auth: FirebaseAuth,
    auth_for_tenant: Callable[[str], FirebaseAuth] | None = None,
    send_invite: Callable[[str, str], None] | None = None,
) -> FirebaseDirectory:
    """Makes the Firebase directory.

    ``auth`` is ``firebase_admin.auth``. ``auth_for_tenant`` gives the auth of a tenant
    (Identity Platform), for example ``firebase_admin.tenant_mgt.auth_for_tenant``. The invite
    and ``set_idp_roles`` use it when they get a tenant. ``send_invite(email, link)`` sends the
    invite link (a password reset link). When it is not given, the adapter does not send it.
    """
    return FirebaseDirectory(auth=auth, auth_for_tenant=auth_for_tenant, send_invite=send_invite)
