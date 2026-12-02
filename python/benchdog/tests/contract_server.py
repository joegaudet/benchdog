"""Serves the admin API handler with the contract fixture, for the HTTP contract suite.

`test-apps/django/contract.test.ts` starts one process for each host. The fixture comes in the
``BENCHDOG_CONTRACT_FIXTURE`` environment variable. The process prints its port on the first
line of its output. The WSGI adapter is for this test only.
"""

import json
import os
from collections.abc import Iterable
from socketserver import ThreadingMixIn
from typing import Any
from urllib.parse import parse_qsl
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server
from wsgiref.types import StartResponse, WSGIEnvironment

from benchdog import MemoryStore
from benchdog.admin_api import Request, create_admin_api

FIXTURE: dict[str, Any] = json.loads(os.environ["BENCHDOG_CONTRACT_FIXTURE"])


def authenticate(request: Request) -> dict[str, Any] | None:
    user = request.headers.get("authorization", "").removeprefix("Bearer ")
    return {"id": user} if user in FIXTURE["roles"] else None


def role_for(user: dict[str, Any], environment: str) -> str | None:
    role: str | None = FIXTURE["roles"][user["id"]].get(environment)
    return role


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


handler = create_admin_api(
    store=MemoryStore(),
    environments=[
        {"name": e["name"], "protected": e["protected"], "promotes_to": e["promotesTo"]}
        for e in FIXTURE["environments"]
    ],
    authenticate=authenticate,
    role_for=role_for,
    actor_for=lambda _request, user: {"id": f"user:{user['id']}"} if user else None,
    cron_secret=FIXTURE["cronSecret"],
    references=FIXTURE["references"],
    groups={"staff": lambda actor: actor["id"] == "user:alice"},
    audience={
        "groups": FIXTURE["audience"]["groups"],
        "actor_types": FIXTURE["audience"]["actorTypes"],
        "lookup_actors": lookup_actors,
    },
)


def app(environ: WSGIEnvironment, start_response: StartResponse) -> Iterable[bytes]:
    length = int(environ.get("CONTENT_LENGTH") or 0)
    response = handler(
        Request(
            method=environ["REQUEST_METHOD"],
            path=environ["PATH_INFO"],
            query=dict(reversed(parse_qsl(environ["QUERY_STRING"], keep_blank_values=True))),
            headers={
                key[5:].replace("_", "-").lower(): value
                for key, value in environ.items()
                if key.startswith("HTTP_")
            }
            | ({"content-type": environ["CONTENT_TYPE"]} if environ.get("CONTENT_TYPE") else {}),
            body=environ["wsgi.input"].read(length),
        )
    )
    start_response(f"{response.status} Status", list(response.headers.items()))
    return [response.body] if isinstance(response.body, bytes) else response.body


class Server(ThreadingMixIn, WSGIServer):
    daemon_threads = True


class Quiet(WSGIRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


if __name__ == "__main__":
    with make_server("127.0.0.1", 0, app, server_class=Server, handler_class=Quiet) as server:
        print(server.server_port, flush=True)
        server.serve_forever()
