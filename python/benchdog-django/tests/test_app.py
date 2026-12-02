from io import StringIO
from pathlib import Path
from typing import Any

import pytest
from django.core.management import call_command
from django.http import HttpResponse
from django.template import Context, Template
from django.test import Client, RequestFactory

from benchdog_django import views
from benchdog_django.middleware import BenchdogMiddleware, BenchdogRequest
from benchdog_django.store import DjangoStore

WHO = {"actor": {"id": "alice"}, "source": "api", "reason": "test"}


def put(environment: str, flag: dict[str, Any]) -> None:
    DjangoStore().write(environment, {"kind": "putFlag", "flag": flag}, WHO)


class Recorder:
    """A view that keeps each request that the middleware gives it."""

    def __init__(self) -> None:
        self.requests: list[BenchdogRequest] = []

    def __call__(self, request: BenchdogRequest) -> HttpResponse:
        self.requests.append(request)
        return HttpResponse()


def signed_in(user: str | None) -> dict[str, Any]:
    return {"HTTP_AUTHORIZATION": f"Bearer {user}"} if user else {}


@pytest.mark.django_db
def test_the_middleware_puts_the_actor_and_a_client_on_the_request() -> None:
    put("production", {"key": "new-checkout", "gates": {"groups": ["staff"]}})
    view = Recorder()
    middleware = BenchdogMiddleware(view)

    middleware(RequestFactory().get("/", **signed_in("user:alice")))
    request = view.requests[0]
    assert request.benchdog_actor == {"id": "user:alice"}
    assert request.benchdog.enabled("new-checkout", request.benchdog_actor) is True
    assert request.benchdog.value("new-checkout", request.benchdog_actor, None) is True

    # The client loads the flag set again after a write.
    put("production", {"key": "new-checkout", "enabled": False, "gates": {"groups": ["staff"]}})
    middleware(RequestFactory().get("/", **signed_in("user:alice")))
    request = view.requests[1]
    assert request.benchdog.enabled("new-checkout", request.benchdog_actor) is False

    middleware(RequestFactory().get("/"))
    assert view.requests[2].benchdog_actor is None


@pytest.mark.django_db
def test_the_template_tag_says_if_a_flag_is_on() -> None:
    put("production", {"key": "new-checkout", "gates": {"actors": ["user:eve"]}})
    template = Template(
        "{% load benchdog %}"
        '{% flag_enabled "new-checkout" as on %}{% if on %}new{% else %}old{% endif %}'
    )
    view = Recorder()
    middleware = BenchdogMiddleware(view)
    for user, text in [("user:eve", "new"), ("user:val", "old"), (None, "old")]:
        middleware(RequestFactory().get("/", **signed_in(user)))
        assert template.render(Context({"request": view.requests[-1]})) == text


@pytest.mark.django_db
def test_the_command_applies_the_due_schedules() -> None:
    step = {"at": "2020-01-01T00:00:00Z", "set": {"gates": {"boolean": True}}}
    put("development", {"key": "ramp", "schedule": [step]})
    out = StringIO()
    call_command("benchdog_schedules", stdout=out)
    assert out.getvalue() == "development: ramp\nproduction: no changes\n"
    assert DjangoStore().load("development")["flags"]["ramp"] == {
        "key": "ramp",
        "gates": {"boolean": True},
    }
    assert DjangoStore().audit_log("development")[-1]["action"] == "schedule.apply"


@pytest.mark.django_db
def test_the_urls_serve_the_api_and_the_dashboard() -> None:
    client = Client()
    response = client.get("/benchdog/api/me", headers={"Authorization": "Bearer alice"})
    assert response.json() == {
        "user": {"id": "alice"},
        "roles": {"development": "admin", "production": "admin"},
    }
    page = client.get("/benchdog/")
    assert page.status_code == 200
    assert b"<title>Benchdog</title>" in page.getvalue()
    assert client.get("/benchdog/missing.js").status_code == 404


@pytest.mark.django_db
def test_the_dashboard_comes_from_the_package_when_dashboard_dir_is_not_set(
    settings: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "index.html").write_text("<title>bundled</title>")
    monkeypatch.setattr(views, "BUNDLED_DASHBOARD", tmp_path)
    settings.BENCHDOG = {k: v for k, v in settings.BENCHDOG.items() if k != "dashboard_dir"}
    assert b"<title>bundled</title>" in Client().get("/benchdog/").getvalue()


@pytest.mark.django_db
def test_a_write_with_a_cookie_only_is_not_signed_in() -> None:
    # A form on another site can send a cookie, but not a custom header (CSRF).
    client = Client()
    body = {"flag": {"key": "a"}, "reason": "x"}
    url = "/benchdog/api/environments/development/flags/a"
    response = client.put(url, body, content_type="application/json")
    assert response.status_code == 401
    ok = client.put(
        url, body, content_type="application/json", headers={"Authorization": "Bearer alice"}
    )
    assert ok.status_code == 200
