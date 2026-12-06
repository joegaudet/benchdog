"""The Flask hook of Benchdog Observe. Install ``benchdog-otel[flask]``, and call it after the
contrib Flask instrumentation (``opentelemetry-instrumentation-flask``)::

    benchdog_otel.flask.code_origin(app)
    app.wsgi_app = benchdog_otel.server_timing(app.wsgi_app)

It uses the options of the newest :func:`benchdog_otel.configure`.
"""

from __future__ import annotations

import flask
from opentelemetry import trace
from opentelemetry.trace import SpanKind

from . import current

__all__ = ["code_origin"]


def code_origin(app: flask.Flask) -> None:
    """Puts the origin of the view on the server span of each request (FR-12), from the code
    object of the view with no stack capture."""

    @app.before_request
    def origin() -> None:
        otel = current()
        span = trace.get_current_span()
        if otel is not None and getattr(span, "kind", None) == SpanKind.SERVER:
            endpoint = flask.request.endpoint
            otel.entry_origin(span, app.view_functions.get(endpoint) if endpoint else None)
