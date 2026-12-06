"""The Clerk Backend API as a directory (decision 12). Roles are organization roles."""

from typing import Any

from ..types import DirectoryPage, DirectoryUser, InviteResult
from ._http import DirectoryError, JsonApi, Transport, full_name, query_string, segment


def _user(u: Any) -> DirectoryUser:
    user: DirectoryUser = {"id": u["id"]}
    primary = u.get("primary_email_address_id")
    for address in u.get("email_addresses") or []:
        if address.get("id") == primary:
            user["email"] = address["email_address"]
            break
    name = full_name(u.get("first_name"), u.get("last_name"))
    if name:
        user["name"] = name
    if u.get("banned") is not None:
        user["blocked"] = u["banned"]
    return user


def _role_key(role: str) -> str:
    """A Clerk role key has the ``org:`` prefix. The claim mapper takes the prefix away."""
    return role if role.startswith("org:") else f"org:{role}"


class ClerkDirectory:
    """The Clerk Backend API as a directory. Make it with ``clerk_directory``."""

    def __init__(self, *, secret_key: str, transport: Transport | None = None) -> None:
        self._api = JsonApi(
            "Clerk",
            "https://api.clerk.com/v1",
            lambda: {"authorization": f"Bearer {secret_key}"},
            transport,
        )

    def get(self, id: str) -> DirectoryUser | None:
        found = self._api.call("GET", f"/users/{segment(id)}")
        return None if found is None else _user(found)

    def invite(
        self,
        email: str,
        name: str | None = None,
        tenant: str | None = None,
        roles: list[str] | None = None,
    ) -> InviteResult:
        """Invites to the app, or to the organization ``tenant`` with the first role.

        The default role in an organization is ``member``. Clerk does not use ``name`` here.
        """
        if tenant:
            role = _role_key(roles[0] if roles else "member")
            body = {"email_address": email, "role": role}
            self._api.call("POST", f"/organizations/{segment(tenant)}/invitations", body)
        else:
            self._api.call("POST", "/invitations", {"email_address": email})
        return {}

    def block(self, id: str) -> None:
        self._api.call("POST", f"/users/{segment(id)}/ban")

    def unblock(self, id: str) -> None:
        self._api.call("POST", f"/users/{segment(id)}/unban")

    def remove(self, id: str) -> None:
        self._api.call("DELETE", f"/users/{segment(id)}")

    def set_idp_roles(self, id: str, roles: list[str], tenant: str | None = None) -> None:
        """Sets the role of the membership in the organization ``tenant``.

        A role belongs to an organization, so give the tenant. A membership has one role.
        """
        if not tenant:
            raise DirectoryError("Clerk: a role belongs to an organization: give the tenant")
        if len(roles) != 1:
            raise DirectoryError("Clerk: a membership has one role")
        path = f"/organizations/{segment(tenant)}/memberships/{segment(id)}"
        self._api.call("PATCH", path, {"role": _role_key(roles[0])})

    # The last method: in the class body, the name "list" is this method after this line.
    def list(
        self, query: str | None = None, limit: int | None = None, cursor: str | None = None
    ) -> DirectoryPage:
        """Finds users with the Clerk search. The cursor is the offset."""
        size = 50 if limit is None else limit
        offset = int(cursor or 0)
        params = {"limit": str(size), "offset": str(offset)}
        if query:
            params["query"] = query
        users = self._api.call("GET", f"/users?{query_string(params)}") or []
        result: DirectoryPage = {"users": [_user(u) for u in users]}
        if len(users) == size:
            result["next"] = str(offset + size)
        return result


def clerk_directory(*, secret_key: str, transport: Transport | None = None) -> ClerkDirectory:
    """Makes the Clerk directory. ``secret_key`` is the secret key of the instance (``sk_...``)."""
    return ClerkDirectory(secret_key=secret_key, transport=transport)
