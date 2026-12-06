"""Serves the admin API and the dashboard with the contract fixture, for the HTTP contract suite.

``test-apps/django/contract.test.ts`` starts one process for each host, with a new SQLite file
in ``BENCHDOG_TEST_DB``. The fixture (``CONTRACT_FIXTURE`` in ``packages/api-tests``) comes in
the ``BENCHDOG_CONTRACT_FIXTURE`` environment variable, as JSON. The process prints its port on
the first line of its output. The API is at ``/benchdog/api``.
"""

import json
import os
import socket
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI, Request
from sqlalchemy import create_engine

from benchdog_fastapi.flags import Benchdog
from benchdog_fastapi.models import metadata

FIXTURE: dict[str, Any] = json.loads(os.environ["BENCHDOG_CONTRACT_FIXTURE"])
ROOT = Path(__file__).resolve().parents[3]


def authenticate(request: Request) -> dict[str, Any] | None:
    user = request.headers.get("Authorization", "").removeprefix("Bearer ")
    return {"id": user} if user in FIXTURE["roles"] else None


def role_for(user: dict[str, Any], environment: str) -> str | None:
    role: str | None = FIXTURE["roles"][user["id"]].get(environment)
    return role


def actor_for(_request: Request, user: dict[str, Any] | None) -> dict[str, Any] | None:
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


def make_app(database: str) -> FastAPI:
    engine = create_engine(f"sqlite:///{database}")
    metadata.create_all(engine)
    benchdog = Benchdog(
        engine=engine,
        environments=[
            {"name": e["name"], "protected": e["protected"], "promotes_to": e["promotesTo"]}
            for e in FIXTURE["environments"]
        ],
        authenticate=authenticate,
        role_for=role_for,
        actor_for=actor_for,
        cron_secret=FIXTURE["cronSecret"],
        references=FIXTURE["references"],
        groups={"staff": lambda actor: actor["id"] == "user:alice"},
        audience={
            "groups": FIXTURE["audience"]["groups"],
            "actor_types": FIXTURE["audience"]["actorTypes"],
            "lookup_actors": lookup_actors,
        },
        dashboard_dir=ROOT / "packages" / "dashboard" / "dist",
    )
    app = FastAPI()
    app.include_router(benchdog.router, prefix="/benchdog")
    return app


if __name__ == "__main__":
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    # Listen before the port goes out: the backlog keeps the first requests until uvicorn runs.
    sock.listen(128)
    print(sock.getsockname()[1], flush=True)
    # An open dashboard stream does not end by itself, so do not wait long for it on stop.
    config = uvicorn.Config(
        make_app(os.environ["BENCHDOG_TEST_DB"]), log_level="warning", timeout_graceful_shutdown=1
    )
    uvicorn.Server(config).run(sockets=[sock])
