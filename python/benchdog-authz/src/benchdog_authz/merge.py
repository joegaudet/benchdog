"""Grants and the merge (SPEC 11.4)."""

from typing import NotRequired, TypedDict

from .types import Grant, Target


class Subject(TypedDict):
    """The part of a principal that the merge reads. A principal is a subject."""

    id: str
    tenant: NotRequired[str]


def in_scope(grant: Grant, target: Target) -> bool:
    """True when a grant is in scope for a target (SPEC 11.4)."""
    tenant = grant.get("tenant")
    resource = grant.get("resource")
    if resource is not None:
        r = target.get("resource")
        return (
            r is not None
            and r.get("id") is not None
            and resource["kind"] == r["kind"]
            and resource["id"] == r.get("id")
            and (tenant is None or tenant == target.get("tenant"))
        )
    return tenant is None or tenant == target.get("tenant")


def claim_grants(principal: Subject, roles: list[str]) -> list[Grant]:
    """The claim roles become grants in the tenant of the principal (SPEC 11.4)."""
    out: list[Grant] = []
    for role in roles:
        grant: Grant = {"subject": principal["id"], "role": role}
        if "tenant" in principal:
            grant["tenant"] = principal["tenant"]
        out.append(grant)
    return out


def effective_roles(
    principal: Subject, claim_roles: list[str], grants: list[Grant], target: Target
) -> list[str]:
    """The effective roles for a target, in sorted order. Deny wins (SPEC 11.4)."""
    allowed: set[str] = set()
    denied: set[str] = set()
    for g in [*claim_grants(principal, claim_roles), *grants]:
        if g["subject"] != principal["id"] or not in_scope(g, target):
            continue
        (denied if g.get("effect") == "deny" else allowed).add(g["role"])
    return sorted(allowed - denied)
