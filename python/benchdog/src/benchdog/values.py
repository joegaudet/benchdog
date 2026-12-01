"""The value conversions of the expression functions (SPEC sections 6.1 and 6.5)."""

import json
import math
import re
from dataclasses import dataclass
from datetime import UTC, datetime

DECIMAL = re.compile(r"-?\d+(\.\d+)?")


@dataclass(frozen=True)
class TimeValue:
    """A point in time, as seconds since the Unix epoch. It is never equal to a number."""

    seconds: float


def is_number(value: object) -> bool:
    """A JSON number. ``True`` and ``False`` are not numbers here, as in JSON."""
    return isinstance(value, int | float) and not isinstance(value, bool)


def parse_time(text: str) -> float | None:
    """Seconds since the epoch of an RFC 3339 time, or ``None``."""
    try:
        moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.timestamp()


def to_number(value: object) -> float | int | None:
    if isinstance(value, int | float) and not isinstance(value, bool):
        return value
    if isinstance(value, str) and DECIMAL.fullmatch(value):
        return float(value) if "." in value else int(value)
    return None


def to_time(value: object) -> TimeValue | None:
    if isinstance(value, int | float) and not isinstance(value, bool):
        return TimeValue(float(value))
    if isinstance(value, str):
        seconds = parse_time(value)
        return None if seconds is None else TimeValue(seconds)
    return None


def string_of(value: object) -> str:
    """``String(x)`` of SPEC section 6.5."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and math.isfinite(value) and value == math.floor(value):
        return str(int(value))
    if isinstance(value, TimeValue):
        return datetime.fromtimestamp(value.seconds, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    if isinstance(value, dict | list):
        return json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    return str(value) if not isinstance(value, float) else repr(value)
