"""The Django hooks of Benchdog Observe. Install ``benchdog-otel[django]``, and add them after the
middleware of the contrib Django instrumentation (``opentelemetry-instrumentation-django``)::

    MIDDLEWARE = [
        ...,
        "benchdog_otel.django.ServerTimingMiddleware",
        "benchdog_otel.django.CodeOriginMiddleware",
    ]

They use the options of the newest :func:`benchdog_otel.configure`.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from django.http import HttpRequest
from django.http.response import HttpResponseBase
from opentelemetry import trace
from opentelemetry.trace import SpanKind

from . import current, is_html, server_timing_value

__all__ = ["CodeOriginMiddleware", "ServerTimingMiddleware"]

GetResponse = Callable[[HttpRequest], HttpResponseBase]


def _view(request: HttpRequest, view_func: Callable[..., Any]) -> Callable[..., Any] | None:
    """The function of a view: for a class view, the method of the request method."""
    view_class = getattr(view_func, "view_class", None)
    if view_class is None:
        return view_func
    handler: Callable[..., Any] | None = getattr(view_class, (request.method or "").lower(), None)
    return handler


class CodeOriginMiddleware:
    """Puts the origin of the view on the server span (FR-12): ``code.function.name``,
    ``code.file.path`` and ``code.line.number``, from the code object of the view with no stack
    capture. A class view gives the method of the request (``OrdersView.post``).

    It also writes the error record of an exception in a view (FR-14). The Django
    instrumentation records the exception on the span.
    """

    def __init__(self, get_response: GetResponse) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        return self.get_response(request)

    def process_view(
        self,
        request: HttpRequest,
        view_func: Callable[..., Any],
        view_args: tuple[Any, ...],
        view_kwargs: dict[str, Any],
    ) -> None:
        otel = current()
        span = trace.get_current_span()
        if otel is not None and getattr(span, "kind", None) == SpanKind.SERVER:
            otel.entry_origin(span, _view(request, view_func))

    def process_exception(self, request: HttpRequest, exception: Exception) -> None:
        otel = current()
        if otel is not None:
            otel.exception_record(exception)


class ServerTimingMiddleware:
    """Adds ``Server-Timing: traceparent;desc="00-<trace>-<span>-01"`` with the current span to
    each ``text/html`` response (FR-8). The RUM core reads it, and puts the page load in the
    trace of the request."""

    def __init__(self, get_response: GetResponse) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        value = server_timing_value()
        response = self.get_response(request)
        if value is not None and is_html(response.get("Content-Type")):
            existing = response.get("Server-Timing")
            response["Server-Timing"] = f"{existing}, {value}" if existing else value
        return response
