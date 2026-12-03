"""Benchdog Observe for Python: a thin layer on the OpenTelemetry SDK.

``configure`` gives the Benchdog resource, OTLP/HTTP export with redaction (OBSERVE.md section 4)
and the W3C trace context. Add the contrib instrumentations of your host (Django, Flask, FastAPI,
Celery, ...) after the call.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import Any, TypeVar

from benchdog.observe import redact
from opentelemetry import context, propagate, trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import ReadableSpan, TracerProvider
from opentelemetry.sdk.trace.export import (
    BatchSpanProcessor,
    SimpleSpanProcessor,
    SpanExporter,
    SpanExportResult,
)
from opentelemetry.trace import Link, SpanKind, Status, StatusCode

__all__ = [
    "JOB_CONTEXT_KEY",
    "TRACE_HEADERS",
    "BenchdogOtel",
    "RedactingSpanExporter",
    "TraceFilter",
    "configure",
    "cors_allow_headers",
    "flag_checked",
    "incoming_context",
    "log_fields",
]

TRACE_HEADERS = ("traceparent", "tracestate", "baggage")
"""The headers of the trace context, for the CORS allow-headers of the API."""

JOB_CONTEXT_KEY = "_benchdog_trace"
"""The key of the trace context in the payload of a job."""

R = TypeVar("R")


class RedactingSpanExporter(SpanExporter):
    """A span exporter that redacts the attributes of each span and event before the export."""

    def __init__(self, inner: SpanExporter, rules: dict[str, Any]) -> None:
        self.inner = inner
        self.rules = rules

    def _clean(self, attributes: Mapping[str, Any] | None) -> dict[str, Any]:
        return redact(dict(attributes or {}), self.rules)

    def export(self, spans: Sequence[ReadableSpan]) -> SpanExportResult:
        clean = [
            ReadableSpan(
                name=span.name,
                context=span.context,
                parent=span.parent,
                resource=span.resource,
                attributes=self._clean(span.attributes),
                events=[
                    type(event)(event.name, self._clean(event.attributes), event.timestamp)
                    for event in span.events
                ],
                links=span.links,
                kind=span.kind,
                status=span.status,
                start_time=span.start_time,
                end_time=span.end_time,
                instrumentation_scope=span.instrumentation_scope,
            )
            for span in spans
        ]
        return self.inner.export(clean)

    def shutdown(self) -> None:
        self.inner.shutdown()

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        return self.inner.force_flush(timeout_millis)


class BenchdogOtel:
    """The result of :func:`configure`."""

    def __init__(self, provider: TracerProvider) -> None:
        self.provider = provider
        self.tracer = provider.get_tracer("benchdog")

    def flush(self) -> None:
        """Exports what is not exported yet."""
        self.provider.force_flush()

    def shutdown(self) -> None:
        """Flushes, and stops the export."""
        self.provider.shutdown()

    def enqueue_job(
        self, name: str, data: Mapping[str, Any], enqueue: Callable[[dict[str, Any]], R]
    ) -> R:
        """Enqueues a job in a producer span. The payload carries the trace context, so the
        worker span is in the same trace. Works with any queue (Celery:
        ``lambda payload: task.delay(payload)``)."""
        with self.tracer.start_as_current_span(
            f"send {name}",
            kind=SpanKind.PRODUCER,
            attributes={"messaging.operation.type": "send"},
        ):
            carrier: dict[str, str] = {}
            propagate.inject(carrier)
            return enqueue({**data, JOB_CONTEXT_KEY: carrier})

    def run_job(self, name: str, data: Mapping[str, Any], fn: Callable[[], R]) -> R:
        """Runs a job in a consumer span: a child of the producer span of the payload, with a
        link to it. An error ends the span with the error status, and is raised again."""
        parent = propagate.extract(data.get(JOB_CONTEXT_KEY) or {})
        producer = trace.get_current_span(parent).get_span_context()
        links = [Link(producer)] if producer.is_valid else []
        with self.tracer.start_as_current_span(
            f"process {name}",
            context=parent,
            kind=SpanKind.CONSUMER,
            links=links,
            attributes={"messaging.operation.type": "process"},
            record_exception=False,
            set_status_on_exception=False,
        ) as span:
            try:
                return fn()
            except Exception as error:
                span.record_exception(error)
                span.set_status(Status(StatusCode.ERROR))
                raise


def configure(
    *,
    service: str,
    environment: str,
    release: str | None = None,
    endpoint: str = "http://localhost:4318",
    rules: dict[str, Any] | None = None,
    exporter: SpanExporter | None = None,
    batch: bool = True,
    install: bool = True,
) -> BenchdogOtel:
    """Starts OpenTelemetry the Benchdog way. ``install=False`` keeps the global tracer
    provider as it is (OpenTelemetry sets it only once in a process), for tests."""
    attributes = {"service.name": service, "deployment.environment.name": environment}
    if release:
        attributes["service.version"] = release
    inner = exporter or OTLPSpanExporter(endpoint=f"{endpoint.rstrip('/')}/v1/traces")
    redacting = RedactingSpanExporter(inner, rules or {})
    provider = TracerProvider(resource=Resource.create(attributes))
    provider.add_span_processor(
        BatchSpanProcessor(redacting) if batch else SimpleSpanProcessor(redacting)
    )
    if install:
        trace.set_tracer_provider(provider)
    return BenchdogOtel(provider)


def flag_checked(key: str, variation: str | None) -> None:
    """Adds a flag check to the current span: ``feature_flag.<key>`` is the variation. Give it
    to ``benchdog.Client(on_evaluation=flag_checked)``."""
    trace.get_current_span().set_attribute(f"feature_flag.{key}", variation or "")


def log_fields() -> dict[str, str]:
    """The ids of the current span, for a log line."""
    span = trace.get_current_span().get_span_context()
    if not span.is_valid:
        return {}
    return {"trace_id": format(span.trace_id, "032x"), "span_id": format(span.span_id, "016x")}


class TraceFilter(logging.Filter):
    """A logging filter that adds ``trace_id`` and ``span_id`` to each record. Use
    ``%(trace_id)s`` in the format."""

    def filter(self, record: logging.LogRecord) -> bool:
        fields = log_fields()
        record.trace_id = fields.get("trace_id", "")
        record.span_id = fields.get("span_id", "")
        return True


def cors_allow_headers(existing: Sequence[str]) -> list[str]:
    """Adds :data:`TRACE_HEADERS` to a CORS allow-headers list."""
    lower = {h.lower() for h in existing}
    return [*existing, *(h for h in TRACE_HEADERS if h not in lower)]


@contextmanager
def incoming_context(headers: Mapping[str, str]) -> Iterator[None]:
    """Runs the block in the trace context of incoming request headers."""
    carrier = {k.lower(): v for k, v in headers.items()}
    token = context.attach(propagate.extract(carrier))
    try:
        yield
    finally:
        context.detach(token)
