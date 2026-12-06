import hashlib
import hmac
import json
import subprocess
import sys
import time
from typing import Any

import pytest
from scripted import ScriptedTransport
from workos import WorkOSClient

from benchdog_authz import MemoryGrantStore
from benchdog_authz.directory import (
    DirectoryAdapter,
    DirectoryError,
    DirectorySyncWebhook,
    directory_sync_webhook,
    workos_directory,
)

MEMBERSHIP = {"data": [{"id": "om_1", "organization_id": "org_1", "status": "active"}]}


def test_lists_gets_invites_deactivates_reactivates_sets_the_role_and_removes() -> None:
    transport = ScriptedTransport(
        [
            {
                "method": "GET",
                "path": "/user_management/users?limit=50&email=ana%40x.com",
                "response": {
                    "data": [{"id": "user_1", "email": "ana@x.com", "first_name": "Ana"}],
                    "list_metadata": {"after": "user_1"},
                },
            },
            {
                "method": "GET",
                "path": "/user_management/users/user_1",
                "response": {"id": "user_1", "email": "ana@x.com"},
            },
            {
                "method": "POST",
                "path": "/user_management/invitations",
                "body": {"email": "bo@x.com", "organization_id": "org_1", "role_slug": "admin"},
                "response": {"id": "inv_1"},
            },
            {
                "method": "GET",
                "path": "/user_management/organization_memberships?user_id=user_1",
                "response": MEMBERSHIP,
            },
            {
                "method": "PUT",
                "path": "/user_management/organization_memberships/om_1/deactivate",
                "response": {},
            },
            {
                "method": "GET",
                "path": "/user_management/organization_memberships?user_id=user_1",
                "response": MEMBERSHIP,
            },
            {
                "method": "PUT",
                "path": "/user_management/organization_memberships/om_1/reactivate",
                "response": {},
            },
            {
                "method": "GET",
                "path": "/user_management/organization_memberships"
                "?user_id=user_1&organization_id=org_1",
                "response": MEMBERSHIP,
            },
            {
                "method": "PUT",
                "path": "/user_management/organization_memberships/om_1",
                "body": {"role_slug": "viewer"},
                "response": {},
            },
            {"method": "DELETE", "path": "/user_management/users/user_1", "status": 204},
        ]
    )
    adapter: DirectoryAdapter = workos_directory(api_key="sk_test", transport=transport)
    assert adapter.list(query="ana@x.com") == {
        "users": [{"id": "user_1", "email": "ana@x.com", "name": "Ana"}],
        "next": "user_1",
    }
    assert adapter.get("user_1") == {"id": "user_1", "email": "ana@x.com"}
    assert adapter.invite("bo@x.com", tenant="org_1", roles=["admin"]) == {}
    adapter.block("user_1")
    adapter.unblock("user_1")
    adapter.set_idp_roles("user_1", ["viewer"], tenant="org_1")
    adapter.remove("user_1")
    transport.done()
    assert transport.requests[0].headers["authorization"] == "Bearer sk_test"


def test_list_with_a_cursor_and_no_next_page_and_a_plain_invite() -> None:
    transport = ScriptedTransport(
        [
            {
                "method": "GET",
                "path": "/user_management/users?limit=10&after=user_1",
                "response": {"data": [], "list_metadata": {"after": None}},
            },
            {
                "method": "POST",
                "path": "/user_management/invitations",
                "body": {"email": "cy@x.com"},
                "response": {"id": "inv_2"},
            },
        ]
    )
    adapter: DirectoryAdapter = workos_directory(api_key="sk_test", transport=transport)
    assert adapter.list(limit=10, cursor="user_1") == {"users": []}
    assert adapter.invite("cy@x.com") == {}
    transport.done()


def test_roles_need_a_tenant_one_role_and_a_membership() -> None:
    transport = ScriptedTransport(
        [
            {
                "method": "GET",
                "path": "/user_management/organization_memberships"
                "?user_id=user_1&organization_id=org_2",
                "response": {"data": []},
            }
        ]
    )
    adapter: DirectoryAdapter = workos_directory(api_key="sk_test", transport=transport)
    with pytest.raises(DirectoryError, match="give the tenant"):
        adapter.set_idp_roles("user_1", ["viewer"])
    with pytest.raises(DirectoryError, match="one role"):
        adapter.set_idp_roles("user_1", ["a", "b"], tenant="org_1")
    with pytest.raises(DirectoryError, match="not in the organization org_2"):
        adapter.set_idp_roles("user_1", ["viewer"], tenant="org_2")
    transport.done()


SECRET = "whsec_test"
ADDED: dict[str, Any] = {
    "directory_id": "dir_1",
    "organization_id": "org_1",
    "user": {"id": "du_1", "email": "ana@x.com"},
    "group": {"id": "g1", "name": "Finance"},
}


def sign(payload: str, t: int | None = None) -> str:
    """Signs as WorkOS does: HMAC SHA-256 of "timestamp.payload". The timestamp is in ms."""
    stamp = int(time.time() * 1000) if t is None else t
    digest = hmac.new(
        SECRET.encode("utf-8"), f"{stamp}.{payload}".encode(), hashlib.sha256
    ).hexdigest()
    return f"t={stamp}, v1={digest}"


def event(name: str, data: dict[str, Any]) -> str:
    return json.dumps({"id": "evt_1", "event": name, "data": data, "created_at": "now"})


class Hook:
    def __init__(self, **options: Any) -> None:
        self.store = MemoryGrantStore()
        self.webhook: DirectorySyncWebhook = directory_sync_webhook(
            workos=WorkOSClient(api_key="sk_test"),
            secret=SECRET,
            store=self.store,
            group_roles={"Finance": "accountant"},
            **options,
        )

    def post(self, body: str, signature: str | None = None) -> tuple[int, dict[str, Any]]:
        return self.webhook.handle(body, sign(body) if signature is None else signature)


def test_grants_the_role_of_a_group_on_join_and_revokes_it_on_leave() -> None:
    hook = Hook()
    assert hook.post(event("dsync.group.user_added", ADDED)) == (200, {"received": True})
    assert hook.store.grants_for("du_1") == [
        {"subject": "du_1", "role": "accountant", "tenant": "org_1"}
    ]
    entry = hook.store.audit_log()[0]
    assert entry["actor"] == {"id": "scim:workos"}
    assert entry["source"] == "external"
    assert entry["reason"] == "Directory Sync"
    status, _ = hook.post(event("dsync.group.user_removed", ADDED))
    assert status == 200
    assert hook.store.grants_for("du_1") == []


def test_revokes_all_the_grants_of_a_deleted_user_in_the_organization() -> None:
    hook = Hook()
    hook.store.grant({"subject": "du_1", "role": "owner", "tenant": "org_9"})
    hook.post(event("dsync.group.user_added", ADDED))
    hook.post(event("dsync.group.user_added", {**ADDED, "group": {"id": "g2", "name": "Other"}}))
    assert len(hook.store.grants_for("du_1")) == 2
    deleted = {"id": "du_1", "directory_id": "dir_1", "organization_id": "org_1"}
    hook.post(event("dsync.user.deleted", deleted))
    kept = [{"subject": "du_1", "role": "owner", "tenant": "org_9"}]
    assert hook.store.grants_for("du_1") == kept


def test_takes_bytes_and_a_subject_function_and_a_directory_with_no_organization() -> None:
    hook = Hook(subject_of=lambda user: f"email:{user.get('email', user['id'])}")
    data = {k: v for k, v in ADDED.items() if k != "organization_id"}
    body = event("dsync.group.user_added", data)
    assert hook.webhook.handle(body.encode("utf-8"), sign(body))[0] == 200
    assert hook.store.list() == [{"subject": "email:ana@x.com", "role": "accountant"}]


def test_refuses_a_bad_signature_with_401_and_changes_nothing() -> None:
    hook = Hook()
    body = event("dsync.group.user_added", ADDED)
    assert hook.post(body, "t=1, v1=00") == (401, {"error": "invalid signature"})
    assert hook.post(body, "") == (401, {"error": "invalid signature"})
    assert hook.post(body, sign(body, int(time.time() * 1000) - 600_000))[0] == 401
    assert hook.post(body, sign(body + " "))[0] == 401
    assert hook.store.list() == []


def test_makes_the_workos_client_when_none_is_given() -> None:
    webhook = directory_sync_webhook(
        api_key="sk_test", secret=SECRET, store=MemoryGrantStore(), group_roles={}
    )
    body = event("dsync.user.created", {"id": "du_2"})
    assert webhook.handle(body, sign(body)) == (200, {"received": True})
    assert webhook.handle(body, "t=1, v1=00")[0] == 401


def test_the_core_and_the_adapters_import_no_vendor_library() -> None:
    code = (
        "import sys, benchdog_authz, benchdog_authz.directory; "
        "assert 'workos' not in sys.modules, 'workos'; "
        "assert 'firebase_admin' not in sys.modules, 'firebase_admin'"
    )
    subprocess.run([sys.executable, "-c", code], check=True)
