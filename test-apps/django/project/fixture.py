"""The contract fixture (``CONTRACT_FIXTURE`` in ``packages/api-tests``) for the BENCHDOG setting.

The fixture comes in the ``BENCHDOG_CONTRACT_FIXTURE`` environment variable, as JSON.
"""

import json
import os
from typing import Any

from django.http import HttpRequest

FIXTURE: dict[str, Any] = json.loads(os.environ["BENCHDOG_CONTRACT_FIXTURE"])


def authenticate(request: HttpRequest) -> dict[str, Any] | None:
    user = request.headers.get("Authorization", "").removeprefix("Bearer ")
    return {"id": user} if user in FIXTURE["roles"] else None


def role_for(user: dict[str, Any], environment: str) -> str | None:
    role: str | None = FIXTURE["roles"][user["id"]].get(environment)
    return role


def actor_for(_request: HttpRequest, user: dict[str, Any] | None) -> dict[str, Any] | None:
    return {"id": f"user:{user['id']}"} if user else None


def lookup_actors(query: dict[str, Any], _user: dict[str, Any]) -> list[dict[str, Any]]:
    text = query.get("q", "").lower()
    return [
        actor
        for actor in FIXTURE["audience"]["actors"]
        if (
            actor["id"] in query["ids"]
            if "ids" in query
            else text in actor["id"].lower() or text in actor["name"].lower()
        )
    ]


GROUPS = {"staff": lambda actor: actor["id"] == "user:alice"}

AUDIENCE = {
    "groups": FIXTURE["audience"]["groups"],
    "actor_types": FIXTURE["audience"]["actorTypes"],
    "lookup_actors": lookup_actors,
}
