# benchdog-authz (Python)

The Python authz core of [Benchdog](https://ember-workbench.dev/benchdog/). Authz gives RBAC and ABAC
checks to the host app. It is a port of the TypeScript core `@benchdog-ts/authz`. It passes the
shared vectors in `spec/vectors/authz/` (SPEC section 11).

The package has:

- Conditions (SPEC 11.3), the decision with an explain trace (SPEC 11.5, 11.6) and query plans
  (SPEC 11.7).
- The merge of claim roles and grants (SPEC 11.4).
- `memory_engine`, the reference engine. It runs in process and needs no engine library.
- The engine adapters for Casbin, Cerbos, OPA and OpenFGA, as extras (see "Engines").
- `create_authz`, the API for the host: `can`, `can_many`, `scope` and `principal_for`.
- Claim mappers for OIDC, Auth0, Clerk, WorkOS, Supabase and Firebase (`benchdog_authz.claims`).
- The authz audit chain (SPEC 11.10) and `MemoryGrantStore`, a store for grants and roles.
- `build_filter`, which turns a query plan into a filter for an ORM or a SQL builder.
- Directory adapters for Auth0, Clerk, WorkOS, Supabase and Firebase, and the WorkOS Directory
  Sync webhook (see "Directory").
- `authorize` and `denied_body` for host adapters, and the fixture of the authz host contract
  (`benchdog_authz.host_contract`). The Django, FastAPI and Flask hosts use it.

The code is synchronous, as the `benchdog` package is.

## A check

```python
from benchdog_authz import MemoryGrantStore, create_authz, memory_engine

policy = {
    "roles": {"viewer": {"permissions": ["invoice.read"]}},
    "rules": [
        {
            "name": "freeze",
            "effect": "deny",
            "permissions": ["invoice.void"],
            "when": {"eq": [{"ref": "context.freeze"}, True]},
        }
    ],
}
grants = MemoryGrantStore()
authz = create_authz(memory_engine(policy), grants=grants)

ana = {"id": "ana", "kind": "user", "tenant": "acme", "roles": ["viewer"], "attributes": {}}
invoice = {"kind": "invoice", "id": "i1", "attributes": {}}
decision = authz.can(ana, "read", invoice)  # {"allow": True, "reason": "ALLOW", ...}
```

When the engine fails, the decision is `{"allow": False, "reason": "ERROR"}`. An error never
allows.

## Claims

Check the token first (for example with PyJWT). Then give the claims to the mapper of your IdP:

```python
from benchdog_authz.claims import map_auth0_claims, map_oidc_claims

principal = map_auth0_claims(claims)
principal = map_oidc_claims(claims, roles_claim="realm_access.roles", tenant_claim="tid")
```

A mapper raises `ValueError` when the token has no subject (`sub`).

## List only what the principal can see

`authz.scope` gives a query plan. `build_filter` turns the plan into a filter. Give it the column
of each reference and a builder for your ORM:

```python
from benchdog_authz import build_filter

plan = authz.scope(ana, "read", "invoice")
where = build_filter(plan, {"resource.id": "id", "resource.tenant": "tenant"}, builder)
```

The filter gives the SPEC 11.3 result for a NULL column. When the plan cannot be a filter,
`build_filter` raises `UnsupportedPlanError`. Then check each record with `authz.can`.

## Stores

A store keeps grants, roles and the audit chain. Each change writes one audit entry. Use
`benchdog_authz.store_contract.AUTHZ_STORE_CONTRACT` to test your store:

```python
import pytest

from benchdog_authz.store_contract import AUTHZ_STORE_CONTRACT, AuthzStoreCase


@pytest.mark.parametrize("case", AUTHZ_STORE_CONTRACT, ids=lambda case: case.__name__)
def test_store(case: AuthzStoreCase) -> None:
    case(MyStore())
```

## Engines

`memory_engine` needs no engine library. For Casbin, Cerbos, OPA or OpenFGA, install the extra
of the engine and import its module from `benchdog_authz.engines`. Each engine has the same
interface as `memory_engine` (`check`, `check_many` and `plan`), so `create_authz` takes each
one. Each engine passes the `decide` and `plan` vectors.

The OPA, Cerbos and OpenFGA engines use the HTTP API of the server with the standard library.
When the server does not answer, the engine raises an error, and `authz.can` gives
`{"allow": False, "reason": "ERROR"}`.

### Casbin

```bash
pip install "benchdog-authz[casbin]"
```

```python
from benchdog_authz.engines.casbin import casbin_engine

engine = casbin_engine(policy)
```

The engine runs pycasbin in process. The default model (`DEFAULT_MODEL_TEXT`) uses the priority
effect, so the first row in the decision order of SPEC 11.5 decides. The functions `bdSubject`
and `bdWhen` read the roles, the direct permissions and the conditions. To use a different
model, give `model=`. It must keep the request shape and the policy shape.

### Cerbos

```bash
pip install "benchdog-authz[cerbos]"
```

```python
import json

from benchdog_authz.engines.cerbos import cerbos_engine, cerbos_policies

for doc in cerbos_policies(policy, resource_kind="benchdog"):
    name = doc["resourcePolicy"]["resource"]
    with open(f"policies/{name}.json", "w") as f:
        json.dump(doc, f)

engine = cerbos_engine(url="http://127.0.0.1:3592", resource_kind="benchdog")
```

`cerbos_policies` gives two resource policies: the decision policy and the explain policy. Put
both in the Cerbos policy store. The engine does not write policies. `engine.loaded(principal)`
is true when Cerbos has the two policies.

The engine puts the tenant, the direct permissions, the permission of the check and the context
in attributes with the `bd_` prefix (`RESERVED`). Do not use these names for your attributes.
An attribute name in a condition must be a CEL identifier.

### OPA

```bash
pip install "benchdog-authz[opa]"
```

```python
from benchdog_authz.engines.opa import opa_engine

engine = opa_engine(policy, url="http://127.0.0.1:8181", package_name="benchdog.authz")
```

The engine makes a Rego package from the policy and puts it on the server before the first call
(`PUT /v1/policies`). If a bundle loads the package, give `upload=False` and put the text of
`rego_module(policy, package_name)` in the bundle. A plan uses OPA partial evaluation
(`POST /v1/compile`). When OPA gives a term that a query plan cannot hold, `plan` raises
`UnsupportedPlanError`.

### OpenFGA

```bash
pip install "benchdog-authz[openfga]"
```

```python
from benchdog_authz.engines.openfga import openfga_engine, sync_openfga

result = sync_openfga(policy, url="http://127.0.0.1:8080", store_id=store_id)
engine = openfga_engine(url="http://127.0.0.1:8080", store_id=store_id, model_id=result.model_id)
```

`sync_openfga` writes the model and the policy tuples (role permissions and rules). It deletes
the old policy tuples. Run it again after each change to the policy, and use the new model id.

OpenFGA cannot report the rule that decided, so a decision has no `policy`. OpenFGA has no
partial evaluation. Thus `plan` gives `"always"` or `"never"` only. When a rule that reads the
resource can change the result, `plan` raises `UnsupportedPlanError`. Then check each record
with `authz.can`.

## Directory

Benchdog keeps no user table. A directory adapter sends user management to the management API
of the IdP (`benchdog_authz.directory`). Each adapter has the `DirectoryAdapter` interface:

| Method | What it does |
| --- | --- |
| `list(query=None, limit=None, cursor=None)` | Gives `{"users": [...], "next": cursor}`. There is no `next` on the last page. |
| `get(id)` | Gives the user, or `None` when the IdP does not have the user. |
| `invite(email, name=None, tenant=None, roles=None)` | Invites the user. Gives `{"id": ...}` when the IdP makes the user now, else `{}`. |
| `block(id)`, `unblock(id)`, `remove(id)` | Blocks, unblocks or deletes the user. |
| `set_idp_roles(id, roles, tenant=None)` | Sets the roles that the IdP gives, in an organization when `tenant` is given. |

A user is a dict with `id` and, when the IdP has them, `email`, `name`, `blocked` and `roles`.
The calls are synchronous. When the IdP gives a status that is not 2xx (and not 404), or when
it refuses a change, the adapter raises `DirectoryError`.

```python
from benchdog_authz.directory import (
    auth0_directory,
    clerk_directory,
    firebase_directory,
    supabase_directory,
    workos_directory,
)

directory = auth0_directory(
    domain="acme.us.auth0.com",
    client_id=client_id,
    client_secret=client_secret,
    connection="Username-Password-Authentication",
    send_invite=send_invite_email,  # (email, link) -> None
)
directory = clerk_directory(secret_key="sk_...")
directory = workos_directory(api_key="sk_...")
directory = supabase_directory(url="https://abc.supabase.co", service_role_key=key)

from firebase_admin import auth, tenant_mgt

directory = firebase_directory(auth=auth, auth_for_tenant=tenant_mgt.auth_for_tenant)
```

The Auth0, Clerk, WorkOS and Supabase adapters use the HTTP API with `urllib.request`. They need
no extra. To send the requests in a different way (for example in a test), give `transport=`: a
function that takes an `HttpRequest` and gives an `HttpResponse`. The Firebase adapter takes the
`auth` module of firebase_admin, or a `TenantAwareAuth`, as a structural type. Thus the package
does not depend on firebase_admin.

Each IdP is different:

- Auth0: the adapter gets a Management API token with the client credentials and keeps it until
  one minute before it expires. Auth0 has no invite for a database user, so `invite` makes the
  user and a password change ticket. Then it calls `send_invite(email, link)`. `set_idp_roles`
  takes role names. With a tenant, it sets the roles of the organization member.
- Clerk: roles are organization roles. A role name gets the `org:` prefix when it does not have
  it. `set_idp_roles` needs a tenant and one role. `block` bans the user.
- WorkOS: roles are the roles of the organization membership. `set_idp_roles` needs a tenant and
  one role. WorkOS has no user ban, so `block` deactivates all the organization memberships of
  the user, and `unblock` reactivates them.
- Supabase: the roles and the tenant are in `app_metadata`. `block` bans the user for 100 years.
  The admin API has no search, so the `query` filter runs on the one page.
- Firebase: the roles are the `roles` custom claim. `set_idp_roles` keeps the other claims.
  `invite` makes the user and a password reset link, then calls `send_invite(email, link)`. With
  a tenant and `auth_for_tenant`, `invite` and `set_idp_roles` use the auth of the tenant.

The IdP keeps its own log of these changes, so they are not in the authz audit chain.

### WorkOS Directory Sync

`directory_sync_webhook` takes the Directory Sync events of WorkOS and changes the grant store.
It checks the signature with the WorkOS SDK, so install the extra:

```bash
pip install "benchdog-authz[workos]"
```

```python
from workos import WorkOSClient

from benchdog_authz.directory import SIGNATURE_HEADER, directory_sync_webhook

webhook = directory_sync_webhook(
    workos=WorkOSClient(api_key="sk_..."),
    secret=webhook_secret,
    store=store,
    group_roles={"Finance": "accountant"},
)

# In the route of your web framework:
status, body = webhook.handle(request_body_bytes, request.headers.get(SIGNATURE_HEADER, ""))
```

The handler has no web framework in it. Give it the raw body of the request (do not parse it
first) and the value of the `WorkOS-Signature` header. Send the status and the JSON body that it
gives.

- `dsync.group.user_added`: when `group_roles` has the group, the user gets the role in the
  organization of the directory.
- `dsync.group.user_removed`: the user loses the role.
- `dsync.user.deleted`: the user loses all the grants in the organization of the directory.

The grant subject is the directory user id. To use a different subject, give
`subject_of=lambda user: ...` (the user has `id` and, when the event has it, `email`). Each
change goes to the authz audit log with the actor `scim:workos`, the source `external` and the
reason `Directory Sync`. A request with a bad signature, or an event older than `tolerance`
seconds (the SDK default is 180), gets 401 and changes nothing. Benchdog does not run a SCIM
server. The other IdPs do not send SCIM group events.

## Development

```bash
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

`uv run pytest` runs the Casbin vectors and the unit tests of all engines. The tests in
`tests/services` need the OPA, Cerbos and OpenFGA servers. The default run does not include
them. To start the servers and run the tests:

```bash
sh ../../scripts/authz-services.sh start
eval "$(sh ../../scripts/authz-services.sh env)" && uv run pytest tests/services
```

The Cerbos test writes its policies to `packages/authz-cerbos/policies`, which the Cerbos server
reads. If the server reads a different directory, set `BENCHDOG_TEST_CERBOS_POLICIES`.
