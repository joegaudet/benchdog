"""Benchdog feature flags for FastAPI: the admin API, the dashboard and a flag client on each
request.

```python
benchdog = Benchdog(
    engine=engine,
    environments=[{"name": "production"}],
    authenticate=authenticate,
    role_for=role_for,
)
app.include_router(benchdog.router, prefix="/benchdog")


@app.get("/checkout")
def checkout(flags: Annotated[Flags, Depends(benchdog.flags)]): ...
```

The options are the options of the Express host, in snake case, as in ``benchdog-django``.
"""

import inspect
import json
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, TypeAlias

import anyio
from benchdog import Client, FlagStore, Result
from benchdog.admin_api import (
    KEEP_ALIVE_SECONDS,
    STREAM_POLL_SECONDS,
    Audience,
    Environment,
    Request,
    User,
    create_admin_api,
)
from benchdog.approvals import ApprovalStore, MemoryApprovalStore
from benchdog.evaluate import Groups
from fastapi import APIRouter, HTTPException
from fastapi import Request as FastAPIRequest
from fastapi.responses import Response, StreamingResponse
from starlette.concurrency import run_in_threadpool
from starlette.staticfiles import StaticFiles

if TYPE_CHECKING:
    from sqlalchemy import Engine

__all__ = ["Authenticate", "Benchdog", "Flags"]

Authenticate: TypeAlias = Callable[[FastAPIRequest], User | Awaitable[User | None] | None]
"""Gives the signed-in user of a request (``{"id": ..., "name": ...}``), or ``None``. It can be
``async``."""

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
API_METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]

# `scripts/bundle-dashboard.sh` copies the dashboard build here before the wheel is built.
BUNDLED_DASHBOARD = Path(__file__).parent / "dashboard"


@dataclass(frozen=True)
class Flags:
    """The flag client and the actor of a request. The dependency ``benchdog.flags`` gives it.

    Evaluation does no I/O.
    """

    client: Client
    """The flag client of the ``environment`` option."""
    actor: dict[str, Any] | None
    """The actor of the request, from ``actor_for`` (default: ``{"id": user["id"]}``)."""

    def enabled(self, key: str, context: dict[str, Any] | None = None) -> bool:
        """Is a boolean flag on for the actor? ``False`` on an error."""
        return self.client.enabled(key, self.actor, context)

    def value(self, key: str, default: Any, context: dict[str, Any] | None = None) -> Any:
        """The value of a flag for the actor, or ``default`` on an error."""
        return self.client.value(key, self.actor, default, context)

    def details(
        self, key: str, default: Any = None, context: dict[str, Any] | None = None
    ) -> Result:
        """The full result for the actor (SPEC section 5.2)."""
        return self.client.details(key, self.actor, default, context)


class Benchdog:
    """The Benchdog flags of an app: the admin API, the dashboard and the flag client.

    ``engine`` is the SQLAlchemy engine of the flag store and the approval requests
    (``benchdog-fastapi[sqlalchemy]``). ``store`` replaces the flag store, for example with a
    ``benchdog.MemoryStore()`` in tests. ``approvals`` replaces the approval store. With no
    engine, the approval requests are in memory. ``environments``, ``authenticate`` and
    ``role_for`` are necessary.

    ``authenticate`` can be ``async``. ``role_for`` and ``actor_for`` run in a thread, as the
    admin API does.
    """

    def __init__(
        self,
        *,
        environments: list[Environment],
        authenticate: Authenticate,
        role_for: Callable[[User, str], str | None],
        engine: "Engine | None" = None,
        store: FlagStore | None = None,
        approvals: ApprovalStore | None = None,
        environment: str | None = None,
        actor_for: Callable[[FastAPIRequest, User | None], dict[str, Any] | None] | None = None,
        groups: Groups | None = None,
        cron_secret: str | None = None,
        references: dict[str, Any] | Callable[[], dict[str, Any]] | None = None,
        audience: Audience | None = None,
        dashboard_dir: str | Path | None = None,
    ) -> None:
        if engine is not None:
            from .store import SQLAlchemyApprovalStore, SQLAlchemyStore

            store = SQLAlchemyStore(engine) if store is None else store
            approvals = SQLAlchemyApprovalStore(engine) if approvals is None else approvals
        if store is None:
            raise ValueError("Benchdog: give an engine or a store.")
        self.store: FlagStore = store
        self.approvals: ApprovalStore = (
            approvals if approvals is not None else MemoryApprovalStore()
        )
        self.environments = environments
        self.environment = environment or environments[0]["name"]
        self.authenticate = authenticate
        self.role_for = role_for
        self.actor_for = actor_for
        self.groups = groups
        self.cron_secret = cron_secret
        self.references = references
        self.audience = audience
        self.dashboard_dir = dashboard_dir
        self.client = Client(store, self.environment, groups=groups)
        """The flag client of the process. :meth:`flags` loads it again after a write."""
        self.version: str | None = None
        self.router = APIRouter(include_in_schema=False)
        """The admin API at ``api/`` and the dashboard. Include it at one prefix, for example
        ``app.include_router(benchdog.router, prefix="/benchdog")``."""
        self.router.add_api_route("/api", self._api, methods=API_METHODS)
        self.router.add_api_route("/api/{path:path}", self._api, methods=API_METHODS)
        self.router.add_api_route("/{path:path}", self._dashboard, methods=["GET", "HEAD"])

    def actor(self, request: FastAPIRequest, user: User | None) -> dict[str, Any] | None:
        """The actor of a request: from ``actor_for``, or ``{"id": user["id"]}``."""
        if self.actor_for is not None:
            return self.actor_for(request, user)
        return {"id": user["id"]} if user else None

    async def user(self, request: FastAPIRequest) -> User | None:
        """The signed-in user of a request, from ``authenticate``."""
        found: Any = (
            self.authenticate(request)
            if inspect.iscoroutinefunction(self.authenticate)
            else await anyio.to_thread.run_sync(self.authenticate, request)
        )
        user: User | None = await found if inspect.isawaitable(found) else found
        return user

    def refresh(self) -> None:
        """Loads the flag set again when the store version changed. It does blocking I/O."""
        version = self.store.version(self.environment)
        if version != self.version:
            self.client.refresh()
            self.version = version

    async def flags(self, request: FastAPIRequest) -> Flags:
        """A dependency: the flag client and the actor of the request.

        It also puts them on ``request.state.benchdog``, for the templates. Each request reads
        the store version (one small query), and the client loads the flag set again only when
        the version changed.
        """
        user = await self.user(request)

        def load() -> Flags:
            self.refresh()
            return Flags(self.client, self.actor(request, user))

        found = await run_in_threadpool(load)
        request.state.benchdog = found
        return found

    async def _api(self, request: FastAPIRequest) -> Response:
        """Serves the admin and client API (``spec/openapi.yaml``) below ``api/``."""
        # A form on another site can send the session cookie, but not a custom header. So a
        # write with no `Authorization` or `X-Benchdog-Source` header is not signed in (CSRF).
        # The dashboard sends `X-Benchdog-Source` with each request.
        headers = request.headers
        signs_in = request.method in SAFE_METHODS or any(
            name in headers for name in ("authorization", "x-benchdog-source")
        )
        user = await self.user(request) if signs_in else None
        handler = create_admin_api(
            store=self.store,
            environments=self.environments,
            authenticate=lambda _request: user,
            role_for=self.role_for,
            actor_for=lambda api_request, found: self.actor(api_request.native, found),
            groups=self.groups,
            audience=self.audience,
            approvals=self.approvals,
            cron_secret=self.cron_secret,
            references=self.references,
        )
        query: dict[str, str] = {}
        for key, value in request.query_params.multi_items():
            query.setdefault(key, value)
        path = request.path_params.get("path") or ""
        response = await run_in_threadpool(
            handler,
            Request(
                method=request.method,
                path=f"/{path}",
                query=query,
                headers={key: value for key, value in headers.items()},
                body=await request.body(),
                native=request,
            ),
        )
        if isinstance(response.body, bytes):
            return Response(response.body, response.status, response.headers)
        body: Iterator[bytes] | AsyncIterator[bytes] = response.body
        if path == "stream":
            # The handler checked the environment. Its stream waits in a thread, so send the
            # same events from the event loop.
            body = self._stream(request, query.get("env", self.environments[0]["name"]))
        return StreamingResponse(body, response.status, response.headers)

    async def _stream(self, request: FastAPIRequest, env: str) -> AsyncIterator[bytes]:
        """The events of ``GET /stream``, as the core handler sends them. It reads the store
        version each second (in a thread), and stops when the client goes away."""
        version = await run_in_threadpool(self.store.version, env)
        yield b": connected\n\n"
        waited = 0.0
        while not await request.is_disconnected():
            await anyio.sleep(STREAM_POLL_SECONDS)
            waited += STREAM_POLL_SECONDS
            current = await run_in_threadpool(self.store.version, env)
            if current != version:
                version = current
                data = json.dumps({"environment": env}, separators=(",", ":"))
                yield f"event: change\ndata: {data}\n\n".encode()
                waited = 0.0
            elif waited >= KEEP_ALIVE_SECONDS:
                yield b": keep-alive\n\n"
                waited = 0.0

    async def _dashboard(self, request: FastAPIRequest) -> Response:
        """Serves the built dashboard from ``dashboard_dir``, or the bundled dashboard."""
        bundled = BUNDLED_DASHBOARD if BUNDLED_DASHBOARD.is_dir() else None
        root = self.dashboard_dir or bundled
        if not root:
            raise HTTPException(404, "The dashboard_dir setting is not set")
        files = StaticFiles(directory=root, check_dir=False)
        return await files.get_response(request.path_params["path"] or "index.html", request.scope)
