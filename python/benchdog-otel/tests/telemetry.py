"""A started wheel for the tests, with the spans and the log records that it exports."""

import importlib.util
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType
from typing import Any

from opentelemetry.sdk._logs import ReadableLogRecord
from opentelemetry.sdk._logs.export import LogRecordExporter, LogRecordExportResult
from opentelemetry.sdk.trace import ReadableSpan
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

import benchdog_otel

RULES = {"redact": [{"id": "stripe", "pattern": "sk_live_[A-Za-z0-9]+", "action": "mask"}]}


class KeepLogs(LogRecordExporter):
    """A log exporter that keeps each record."""

    def __init__(self) -> None:
        self.kept: list[ReadableLogRecord] = []

    def export(self, batch: Sequence[ReadableLogRecord]) -> LogRecordExportResult:
        self.kept.extend(batch)
        return LogRecordExportResult.SUCCESS

    def shutdown(self) -> None:
        pass

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        return True

    def get_finished_logs(self) -> list[ReadableLogRecord]:
        return list(self.kept)


class Telemetry:
    """A started wheel on a project folder, with the spans and the log records it exports."""

    def __init__(self, root: Path, **options: Any) -> None:
        self.root = root
        self.spans = InMemorySpanExporter()
        self.logs = KeepLogs()
        self.otel = benchdog_otel.configure(
            service="shop-api",
            environment="production",
            release="2.0.0",
            rules=RULES,
            exporter=self.spans,
            log_exporter=self.logs,
            batch=False,
            install=False,
            project_root=str(root),
            **options,
        )

    def load(self, path: str, source: str) -> ModuleType:
        """Writes a module of the project and imports it."""
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(source)
        name = f"project_{abs(hash((str(self.root), path)))}"
        spec = importlib.util.spec_from_file_location(name, file)
        assert spec is not None
        assert spec.loader is not None
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def span(self, name: str) -> ReadableSpan:
        return next(s for s in self.spans.get_finished_spans() if s.name == name)

    def code(self, name: str) -> dict[str, Any]:
        """The ``code.*`` attributes of the span."""
        attributes = dict(self.span(name).attributes or {})
        return {k: v for k, v in attributes.items() if k.startswith("code.")}

    def records(self) -> list[ReadableLogRecord]:
        return list(self.logs.get_finished_logs())

    def error(self) -> dict[str, Any]:
        """The attributes of the one error record."""
        errors = [r for r in self.records() if r.log_record.severity_text == "ERROR"]
        assert len(errors) == 1
        return dict(errors[0].log_record.attributes or {})


def lines(*numbered: tuple[int, str]) -> str:
    """A source file with each text at its line number, and blank lines between."""
    out: list[str] = []
    for number, text in numbered:
        out.extend([""] * (number - 1 - len(out)))
        out.append(text)
    return "\n".join(out) + "\n"
