import sys
from io import StringIO
from pathlib import Path
from typing import Annotated, Any

import anyio
import pytest
from benchdog import MemoryStore
from fastapi import Depends, FastAPI, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient
from jinja2 import DictLoader, Environment
from sqlalchemy import create_engine

from benchdog_fastapi import flags as flags_module
from benchdog_fastapi.flags import Benchdog, Flags
from benchdog_fastapi.models import metadata
from benchdog_fastapi.schedules import main
from benchdog_fastapi.store import SQLAlchemyApprovalStore, SQLAlchemyStore
from benchdog_fastapi.templating import flag_enabled

WHO = {"actor": {"id": "alice"}, "source": "api", "reason": "test"}
DASHBOARD = Path(__file__).parent / "dashboard"


def authenticate(request: Request) -> dict[str, Any] | None:
    user = request.headers.get("Authorization", "").removeprefix("Bearer ")
    return {"id": user} if user else None


def role_for(user: dict[str, Any], environment: str) -> str | None:
    return "admin" if user["id"] == "alice" else "viewer"


def make(tmp_path: Path, **options: Any) -> Benchdog:
    """The options of the Django tests, on a SQLite file."""
    engine = create_engine(f"sqlite:///{tmp_path / 'flags.sqlite3'}")
    metadata.create_all(engine)
    settings: dict[str, Any] = {
        "engine": engine,
        "environments": [
            {"name": "development", "promotes_to": "production"},
            {"name": "production"},
        ],
        "environment": "production",
        "authenticate": authenticate,
        "role_for": role_for,
        "groups": {"staff": lambda actor: actor["id"] == "user:alice"},
        "dashboard_dir": DASHBOARD,
        **options,
    }
    return Benchdog(**settings)


@pytest.fixture
def benchdog(tmp_path: Path) -> Benchdog:
    return make(tmp_path)


def put(benchdog: Benchdog, environment: str, flag: dict[str, Any]) -> None:
    benchdog.store.write(environment, {"kind": "putFlag", "flag": flag}, WHO)


def signed_in(user: str | None) -> dict[str, str]:
    return {"Authorization": f"Bearer {user}"} if user else {}


def app_of(benchdog: Benchdog) -> FastAPI:
    app = FastAPI()
    app.include_router(benchdog.router, prefix="/benchdog")
    return app


def test_the_options_make_the_sqlalchemy_stores(benchdog: Benchdog) -> None:
    assert isinstance(benchdog.store, SQLAlchemyStore)
    assert isinstance(benchdog.approvals, SQLAlchemyApprovalStore)
    assert benchdog.client.environment == "production"
    memory = MemoryStore()
    other = Benchdog(
        store=memory,
        environments=[{"name": "development"}],
        authenticate=authenticate,
        role_for=role_for,
    )
    assert (other.store, other.client.environment) == (memory, "development")
    with pytest.raises(ValueError, match="engine or a store"):
        Benchdog(environments=[{"name": "e"}], authenticate=authenticate, role_for=role_for)


def test_the_dependency_puts_the_actor_and_a_client_on_the_request(benchdog: Benchdog) -> None:
    put(benchdog, "production", {"key": "new-checkout", "gates": {"groups": ["staff"]}})
    seen: list[Flags] = []
    app = FastAPI()

    @app.get("/")
    def index(request: Request, flags: Annotated[Flags, Depends(benchdog.flags)]) -> None:
        assert request.state.benchdog is flags
        seen.append(flags)

    client = TestClient(app)
    client.get("/", headers=signed_in("user:alice"))
    flags = seen[0]
    assert flags.actor == {"id": "user:alice"}
    assert flags.client is benchdog.client
    assert flags.enabled("new-checkout") is True
    assert flags.value("new-checkout", None) is True
    assert flags.details("new-checkout").variation == "on"

    # The client loads the flag set again after a write.
    put(benchdog, "production", {"key": "new-checkout", "enabled": False, "gates": {}})
    client.get("/", headers=signed_in("user:alice"))
    assert seen[1].enabled("new-checkout") is False

    client.get("/")
    assert seen[2].actor is None


def test_authenticate_and_actor_for_can_be_async_and_custom(tmp_path: Path) -> None:
    async def who(request: Request) -> dict[str, Any] | None:
        return authenticate(request)

    def actor_for(request: Request, user: dict[str, Any] | None) -> dict[str, Any] | None:
        return {"id": f"user:{user['id']}", "path": request.url.path} if user else None

    benchdog = make(tmp_path, authenticate=who, actor_for=actor_for)
    put(benchdog, "production", {"key": "beta", "gates": {"actors": ["user:eve"]}})
    app = app_of(benchdog)

    @app.get("/")
    def index(flags: Annotated[Flags, Depends(benchdog.flags)]) -> dict[str, Any]:
        return {"actor": flags.actor, "beta": flags.enabled("beta")}

    client = TestClient(app)
    assert client.get("/", headers=signed_in("eve")).json() == {
        "actor": {"id": "user:eve", "path": "/"},
        "beta": True,
    }
    assert client.get("/").json() == {"actor": None, "beta": False}
    # The admin API uses the same functions.
    me = client.get("/benchdog/api/me", headers=signed_in("alice")).json()
    assert me["user"] == {"id": "alice"}
    payload = client.get("/benchdog/api/client", headers=signed_in("eve")).json()
    assert payload["environment"] == "development"


def test_the_template_function_says_if_a_flag_is_on(benchdog: Benchdog) -> None:
    put(benchdog, "production", {"key": "new-checkout", "gates": {"actors": ["user:eve"]}})
    page = '{% if flag_enabled("new-checkout") %}new{% else %}old{% endif %}'
    templates = Jinja2Templates(env=Environment(loader=DictLoader({"page.html": page})))
    templates.env.globals["flag_enabled"] = flag_enabled
    app = FastAPI()

    @app.get("/", response_class=HTMLResponse)
    def index(request: Request, _: Annotated[Flags, Depends(benchdog.flags)]) -> Any:
        return templates.TemplateResponse(request, "page.html")

    @app.get("/no-flags", response_class=HTMLResponse)
    def no_flags(request: Request) -> Any:
        return templates.TemplateResponse(request, "page.html")

    client = TestClient(app)
    for user, text in [("user:eve", "new"), ("user:val", "old"), (None, "old")]:
        assert client.get("/", headers=signed_in(user)).text == text
    with pytest.raises(RuntimeError, match=r"Depends\(benchdog.flags\)"):
        client.get("/no-flags")


SCHEDULED: Benchdog | None = None


def test_the_command_applies_the_due_schedules(
    benchdog: Benchdog, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    step = {"at": "2020-01-01T00:00:00Z", "set": {"gates": {"boolean": True}}}
    put(benchdog, "development", {"key": "ramp", "schedule": [step]})
    monkeypatch.setattr(sys.modules[__name__], "SCHEDULED", benchdog)
    out = StringIO()
    assert main([f"{__name__}:SCHEDULED"], out) == 0
    assert out.getvalue() == "development: ramp\nproduction: no changes\n"
    assert benchdog.store.load("development")["flags"]["ramp"] == {
        "key": "ramp",
        "gates": {"boolean": True},
    }
    assert benchdog.store.audit_log("development")[-1]["action"] == "schedule.apply"

    for bad in [__name__, f"{__name__}:WHO", f"{__name__}:nope", "no_such_module:x"]:
        with pytest.raises(SystemExit):
            main([bad])
    assert "is not a Benchdog" in capsys.readouterr().err


def test_the_router_serves_the_api_and_the_dashboard(benchdog: Benchdog) -> None:
    client = TestClient(app_of(benchdog))
    response = client.get("/benchdog/api/me", headers={"Authorization": "Bearer alice"})
    assert response.json() == {
        "user": {"id": "alice"},
        "roles": {"development": "admin", "production": "admin"},
    }
    assert response.headers["content-type"] == "application/json"
    problem = client.get("/benchdog/api", headers={"Authorization": "Bearer alice"})
    assert (problem.status_code, problem.json()["code"]) == (404, "NOT_FOUND")
    flags = client.get(
        "/benchdog/api/environments/development/flags?x=1&x=2",
        headers={"Authorization": "Bearer alice"},
    )
    assert flags.status_code == 200
    page = client.get("/benchdog/")
    assert page.status_code == 200
    assert "<title>Benchdog</title>" in page.text
    assert client.get("/benchdog", follow_redirects=True).text == page.text
    assert client.get("/benchdog/missing.js").status_code == 404
    # The path reaches the app as /benchdog/../test_flags.py. The file is there, but not in
    # the dashboard folder.
    assert client.get("/benchdog/%2e%2e/test_flags.py").status_code == 404
    assert client.get("/benchdog/..%2ftest_flags.py").status_code == 404
    # The routes are not in the OpenAPI document of the app.
    assert not [p for p in client.get("/openapi.json").json()["paths"] if "benchdog" in p]


def test_the_dashboard_comes_from_the_package_when_dashboard_dir_is_not_set(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bundled = tmp_path / "bundled"
    bundled.mkdir()
    (bundled / "index.html").write_text("<title>bundled</title>")
    monkeypatch.setattr(flags_module, "BUNDLED_DASHBOARD", bundled)
    client = TestClient(app_of(make(tmp_path, dashboard_dir=None)))
    assert "<title>bundled</title>" in client.get("/benchdog/").text

    monkeypatch.setattr(flags_module, "BUNDLED_DASHBOARD", tmp_path / "none")
    response = client.get("/benchdog/")
    assert response.status_code == 404
    assert response.json() == {"detail": "The dashboard_dir setting is not set"}


def test_a_write_with_a_cookie_only_is_not_signed_in(tmp_path: Path) -> None:
    # A form on another site can send a cookie, but not a custom header (CSRF).
    def from_cookie(request: Request) -> dict[str, Any] | None:
        user = request.cookies.get("user")
        return {"id": user} if user else None

    client = TestClient(app_of(make(tmp_path, authenticate=from_cookie)), cookies={"user": "alice"})
    body = {"flag": {"key": "a"}, "reason": "x"}
    url = "/benchdog/api/environments/development/flags/a"
    assert client.put(url, json=body).status_code == 401
    assert client.get(url).status_code == 404  # A read signs in: the flag is not there.
    ok = client.put(url, json=body, headers={"X-Benchdog-Source": "dashboard"})
    assert ok.status_code == 200
    assert client.put(url, json=body, headers={"Authorization": "Bearer x"}).status_code == 200


def test_a_protected_environment_keeps_the_approval_in_the_database(tmp_path: Path) -> None:
    benchdog = make(tmp_path, environments=[{"name": "production", "protected": True}])
    client = TestClient(app_of(benchdog))
    response = client.put(
        "/benchdog/api/environments/production/flags/a",
        json={"flag": {"key": "a"}, "reason": "ship"},
        headers={"Authorization": "Bearer alice"},
    )
    assert response.status_code == 202
    again = make(tmp_path, environments=[{"name": "production", "protected": True}])
    assert [a["id"] for a in again.approvals.list("production")] == [response.json()["id"]]


class Tab:
    """A client of the stream that goes away after a few checks."""

    def __init__(self, checks: int) -> None:
        self.checks = checks

    async def is_disconnected(self) -> bool:
        self.checks -= 1
        return self.checks < 0


def test_the_stream_sends_a_change_and_stops_when_the_client_goes_away(
    benchdog: Benchdog, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(flags_module, "STREAM_POLL_SECONDS", 0.01)
    monkeypatch.setattr(flags_module, "KEEP_ALIVE_SECONDS", 0.02)

    async def read() -> list[bytes]:
        chunks: list[bytes] = []
        async for chunk in benchdog._stream(Tab(6), "development"):  # type: ignore[arg-type]
            chunks.append(chunk)
            if len(chunks) == 1:
                await anyio.to_thread.run_sync(put, benchdog, "development", {"key": "a"})
        return chunks

    chunks = anyio.run(read)
    assert chunks[:2] == [
        b": connected\n\n",
        b'event: change\ndata: {"environment":"development"}\n\n',
    ]
    assert b": keep-alive\n\n" in chunks[2:]


def test_the_stream_of_an_unknown_environment_is_a_problem(benchdog: Benchdog) -> None:
    response = TestClient(app_of(benchdog)).get("/benchdog/api/stream?env=nope")
    assert (response.status_code, response.json()["code"]) == (404, "NOT_FOUND")
