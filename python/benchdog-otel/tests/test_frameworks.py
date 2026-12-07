"""The Django and Flask hooks: the view origin, the exception record and Server-Timing."""

import json
from collections.abc import Iterator
from pathlib import Path

import django
import pytest
import shop_urls
from django.conf import settings
from django.test import Client
from telemetry import Telemetry
from werkzeug.test import Client as WsgiClient

import benchdog_otel.flask

ROOT = Path(__file__).parent

if not settings.configured:
    settings.configure(
        DEBUG=False,
        ALLOWED_HOSTS=["testserver"],
        ROOT_URLCONF="shop_urls",
        MIDDLEWARE=[
            "shop_urls.ServerSpanMiddleware",
            "benchdog_otel.django.ServerTimingMiddleware",
            "benchdog_otel.django.CodeOriginMiddleware",
        ],
        LOGGING_CONFIG=None,
    )
    django.setup()


@pytest.fixture
def telemetry() -> Iterator[Telemetry]:
    started = Telemetry(ROOT)
    shop_urls.tracer = started.otel.tracer
    yield started
    started.otel.shutdown()


def line_of(text: str) -> int:
    """The line of the text in ``shop_urls.py``."""
    return (ROOT / "shop_urls.py").read_text().splitlines().index(text) + 1


def test_the_django_server_span_has_the_origin_of_the_view(telemetry: Telemetry) -> None:
    Client().get("/checkout")
    Client().post("/orders")
    assert telemetry.code("GET /checkout") == {
        "code.function.name": "checkout",
        "code.file.path": "shop_urls.py",
        "code.line.number": line_of("def checkout(request: HttpRequest) -> HttpResponse:"),
    }
    assert telemetry.code("POST /orders") == {
        "code.function.name": "OrdersView.post",
        "code.file.path": "shop_urls.py",
        "code.line.number": line_of("    def post(self, request: HttpRequest) -> JsonResponse:"),
    }


def test_code_origin_false_turns_off_the_view_origin() -> None:
    started = Telemetry(ROOT, code_origin=False)
    shop_urls.tracer = started.otel.tracer
    Client().get("/checkout")
    assert started.code("GET /checkout") == {}


def test_a_django_view_exception_writes_an_error_record(telemetry: Telemetry) -> None:
    response = Client(raise_request_exception=False).get("/pay")
    assert response.status_code == 500
    record = telemetry.error()
    assert record["exception.type"] == "CardDeclined"
    frames = json.loads(record["benchdog.frames"])
    assert (frames[0]["function"], frames[0]["file"], frames[0]["line"]) == (
        "pay",
        "shop_urls.py",
        line_of('    raise CardDeclined("card_declined")'),
    )
    assert frames[0]["context"]["lines"][3] == '    raise CardDeclined("card_declined")'
    span = telemetry.span("GET /pay")
    [log] = [r.log_record for r in telemetry.records()]
    assert span.context is not None
    assert log.span_id == span.context.span_id


def test_the_django_middleware_adds_server_timing_to_html(telemetry: Telemetry) -> None:
    page = Client().get("/checkout")
    span = telemetry.span("GET /checkout").context
    assert span is not None
    trace_id, span_id = format(span.trace_id, "032x"), format(span.span_id, "016x")
    assert page["Server-Timing"] == f'traceparent;desc="00-{trace_id}-{span_id}-01"'
    assert "Server-Timing" not in Client().post("/orders")


def test_the_flask_server_span_has_the_origin_of_the_view(telemetry: Telemetry) -> None:
    benchdog_otel.flask.code_origin(shop_urls.flask_app)
    client = WsgiClient(shop_urls.server_span(shop_urls.flask_app))
    assert client.get("/basket").status_code == 200
    assert telemetry.code("GET /basket") == {
        "code.function.name": "basket",
        "code.file.path": "shop_urls.py",
        "code.line.number": line_of('@flask_app.get("/basket")'),
    }
