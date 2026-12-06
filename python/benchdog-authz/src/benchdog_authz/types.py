"""The types of the authz contract (SPEC section 11). They are the TypeScript types in Python.

The values are plain JSON objects, so the types are ``TypedDict`` types. A dict from a JSON
file can go where a type is needed.
"""

from typing import Any, Literal, NotRequired, Protocol, TypeAlias, TypedDict

Context: TypeAlias = dict[str, Any]
"""Facts about the request, made by the host (SPEC 11.1)."""

Condition: TypeAlias = bool | dict[str, Any]
"""A condition (SPEC 11.3): ``True``, ``False``, or an object with one operator key."""

Operand: TypeAlias = Any
"""A literal (a string, a number, a boolean, ``None`` or a list of these) or ``{"ref": path}``."""

Kind: TypeAlias = Literal["user", "service"]
Effect: TypeAlias = Literal["allow", "deny"]
Reason: TypeAlias = Literal["ALLOW", "DENY", "NO_MATCH", "ERROR"]
Step: TypeAlias = Literal["deny", "role", "permission", "allow"]
AuditSource: TypeAlias = Literal["dashboard", "api", "cli", "code", "worker", "external"]


class Principal(TypedDict):
    """Who asks (SPEC 11.1). An identity adapter makes it."""

    id: str
    kind: Kind
    tenant: NotRequired[str]
    roles: list[str]
    """Before a check: the claim roles. The core gives the engine the effective roles."""
    permissions: NotRequired[list[str]]
    """Permission patterns given to the principal directly, for example from token scopes."""
    attributes: dict[str, Any]


class Resource(TypedDict):
    """What the principal acts on (SPEC 11.1)."""

    kind: str
    id: NotRequired[str]
    tenant: NotRequired[str]
    attributes: dict[str, Any]


class Rule(TypedDict):
    name: str
    effect: Effect
    permissions: list[str]
    when: Condition
    description: NotRequired[str]


class RoleDefinition(TypedDict):
    """A role: a list of permission patterns (SPEC 11.2, 11.10)."""

    permissions: list[str]
    description: NotRequired[str]


class Policy(TypedDict):
    """Roles and rules (SPEC 11.2)."""

    roles: dict[str, RoleDefinition]
    rules: list[Rule]


class GrantResource(TypedDict):
    kind: str
    id: str


class Grant(TypedDict):
    """A role for a subject in a scope (SPEC 11.4)."""

    subject: str
    role: str
    effect: NotRequired[Effect]
    tenant: NotRequired[str]
    resource: NotRequired[GrantResource]


class TargetResource(TypedDict):
    kind: str
    id: NotRequired[str]


class Target(TypedDict, total=False):
    """The tenant and (optionally) the resource of a check (SPEC 11.4)."""

    tenant: str
    resource: TargetResource


class ExplainStep(TypedDict):
    step: Step
    name: str
    matched: bool


class Decision(TypedDict):
    """The result of a check (SPEC 11.5)."""

    allow: bool
    reason: Reason
    policy: NotRequired[str]
    """The rule, role or permission that decided."""
    trace: NotRequired[list[ExplainStep]]
    """Only when explain is on (SPEC 11.6)."""


class PlanCondition(TypedDict):
    condition: Condition


QueryPlan: TypeAlias = Literal["always", "never"] | PlanCondition
"""``"always"``, ``"never"``, or a condition on ``resource.*`` (SPEC 11.7)."""


class Check(TypedDict):
    action: str
    resource: Resource


class Actor(TypedDict):
    id: str
    name: NotRequired[str]


class StoreAuditInput(TypedDict):
    """Who made a change to the authz store, from where, and why (SPEC 11.10)."""

    actor: Actor
    source: AuditSource
    reason: NotRequired[str]


class PolicyEngine(Protocol):
    """The port that each policy engine adapter implements (ADR 0102).

    The principal has its effective roles for the resource (SPEC 11.4).
    """

    def check(
        self,
        principal: Principal,
        action: str,
        resource: Resource,
        context: Context | None = None,
    ) -> Decision: ...

    def check_many(
        self, principal: Principal, checks: list[Check], context: Context | None = None
    ) -> list[Decision]: ...

    def plan(
        self, principal: Principal, action: str, kind: str, context: Context | None = None
    ) -> QueryPlan: ...


class GrantStore(Protocol):
    """Where the dashboard grants live."""

    def grants_for(self, subject: str) -> list[Grant]: ...

    def grant(self, grant: Grant, audit: StoreAuditInput | None = None) -> None:
        """Adds a grant. A grant that the store has already gives no change and no audit entry."""
        ...

    def revoke(self, grant: Grant, audit: StoreAuditInput | None = None) -> None: ...

    def list(self) -> list[Grant]: ...


class AuthzStore(GrantStore, Protocol):
    """A grant store that also keeps roles and the authz audit chain (SPEC 11.10)."""

    def roles(self) -> dict[str, RoleDefinition]: ...

    def put_role(
        self, name: str, role: RoleDefinition, audit: StoreAuditInput | None = None
    ) -> None: ...

    def delete_role(self, name: str, audit: StoreAuditInput | None = None) -> None: ...

    def audit_log(self) -> list[dict[str, Any]]:
        """The authz audit entries, oldest first."""
        ...


class DirectoryUser(TypedDict):
    """A user in the directory of the IdP. The dict has only the keys that have a value."""

    id: str
    email: NotRequired[str]
    name: NotRequired[str]
    blocked: NotRequired[bool]
    roles: NotRequired[list[str]]
    """The roles that the IdP gives (for example Auth0 roles or the Clerk org role)."""


class DirectoryPage(TypedDict):
    """One page of users. ``next`` is the cursor of the next page. It is not there at the end."""

    users: list[DirectoryUser]
    next: NotRequired[str]


class InviteResult(TypedDict, total=False):
    """The result of an invite. ``id`` is the new user, when the IdP makes the user now."""

    id: str


class DirectoryAdapter(Protocol):
    """User management through the management API of the IdP (decision 12).

    Benchdog keeps no user table: these calls go to the IdP. Generic OIDC has no directory API.
    Use a host hook there.
    """

    def get(self, id: str) -> DirectoryUser | None:
        """Gives the user, or ``None`` when the IdP does not have the user."""
        ...

    def invite(
        self,
        email: str,
        name: str | None = None,
        tenant: str | None = None,
        roles: list[str] | None = None,
    ) -> InviteResult: ...

    def block(self, id: str) -> None: ...

    def unblock(self, id: str) -> None: ...

    def remove(self, id: str) -> None: ...

    def set_idp_roles(self, id: str, roles: list[str], tenant: str | None = None) -> None:
        """Sets the roles that the IdP gives to the user, in a tenant (an organization) if given."""
        ...

    # The last method: in the class body, the name "list" is this method after this line.
    def list(
        self, query: str | None = None, limit: int | None = None, cursor: str | None = None
    ) -> DirectoryPage:
        """Gives one page of users. ``query`` finds users by email."""
        ...


class UnsupportedPlanError(Exception):
    """An engine cannot express a plan in the query plan grammar (SPEC 11.7)."""
