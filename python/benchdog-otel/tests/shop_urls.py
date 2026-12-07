"""The views of the Django and Flask tests. The tests use the folder of this file as the project
root, so the code origin of these views is in ``shop_urls.py``."""

from collections.abc import Callable, Iterable
from typing import Any

import flask
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.http.response import HttpResponseBase
from django.urls import path
from django.views import View
from opentelemetry.trace import SpanKind, Tracer

tracer: Tracer | None = None
"""The tracer of the server spans. The tests set it."""


class CardDeclined(Exception):
    pass


def checkout(request: HttpRequest) -> HttpResponse:
    return HttpResponse("<p>Pay</p>")


class OrdersView(View):
    def post(self, request: HttpRequest) -> JsonResponse:
        return JsonResponse({"id": 7})


def pay(request: HttpRequest) -> HttpResponse:
    raise CardDeclined("card_declined")


urlpatterns = [
    path("checkout", checkout),
    path("orders", OrdersView.as_view()),
    path("pay", pay),
]


class ServerSpanMiddleware:
    """Starts the server span, as the contrib Django instrumentation does."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponseBase]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        assert tracer is not None
        name = f"{request.method} {request.path}"
        with tracer.start_as_current_span(name, kind=SpanKind.SERVER):
            return self.get_response(request)


flask_app = flask.Flask("shop")


@flask_app.get("/basket")
def basket() -> str:
    return "<p>Basket</p>"


def server_span(app: Callable[..., Iterable[bytes]]) -> Callable[..., Iterable[bytes]]:
    """A WSGI middleware that starts the server span, as the contrib WSGI instrumentation does."""

    def wrapped(environ: dict[str, Any], start_response: Callable[..., Any]) -> Iterable[bytes]:
        assert tracer is not None
        name = f"{environ['REQUEST_METHOD']} {environ['PATH_INFO']}"
        with tracer.start_as_current_span(name, kind=SpanKind.SERVER):
            return list(app(environ, start_response))

    return wrapped
