"""The Observe rules of spec/OBSERVE.md: typed events, exposure dedupe, consent, redaction,
replay masks and issue fingerprints. The TypeScript and Ruby cores have the same functions."""

import hashlib
import hmac
import re
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Final

from .audit import canonical_json

OBSERVE_VERSION: Final = "0.5"
"""The version of spec/OBSERVE_VERSION that this package follows."""

MASK: Final = "[REDACTED]"
"""The text that ``mask`` puts in place of a value or a match."""


def _utf16(text: str) -> bytes:
    return text.encode("utf-16-be")


def _ascii_lower(text: str) -> str:
    return re.sub(r"[A-Z]", lambda m: m.group(0).lower(), text)


# ---- Typed events (section 1) ----


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


_TYPES: dict[str, Callable[[Any], bool]] = {
    "string": lambda v: isinstance(v, str),
    "number": _is_number,
    "integer": lambda v: _is_number(v) and float(v).is_integer(),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
    "array": lambda v: isinstance(v, list),
    "object": lambda v: isinstance(v, dict),
}


def _json_equal(a: Any, b: Any) -> bool:
    if _is_number(a) and _is_number(b):
        return bool(a == b)
    return type(a) is type(b) and bool(a == b)


def _pointer(path: str, name: str | int) -> str:
    return f"{path}/{str(name).replace('~', '~0').replace('/', '~1')}"


def validate_event(file: dict[str, Any], name: str, properties: Any) -> dict[str, Any]:
    """Checks one event against the events file (OBSERVE.md section 1.2)."""
    schema = file["events"].get(name)
    if schema is None:
        return {"valid": False, "errors": [{"path": "", "code": "UNKNOWN_EVENT"}]}
    errors: list[dict[str, str]] = []

    def check(s: dict[str, Any], value: Any, path: str) -> None:
        if "type" in s:
            types = s["type"] if isinstance(s["type"], list) else [s["type"]]
            if not any(_TYPES[t](value) for t in types):
                errors.append({"path": path, "code": "TYPE"})
                return
        if "enum" in s and not any(_json_equal(item, value) for item in s["enum"]):
            errors.append({"path": path, "code": "ENUM"})
            return
        if isinstance(value, dict):
            for key in s.get("required", []):
                if key not in value:
                    errors.append({"path": _pointer(path, key), "code": "REQUIRED"})
            properties = s.get("properties", {})
            for key, v in value.items():
                if key in properties:
                    check(properties[key], v, _pointer(path, key))
                elif s.get("additionalProperties") is False:
                    errors.append({"path": _pointer(path, key), "code": "ADDITIONAL"})
        if isinstance(value, list) and "items" in s:
            for i, v in enumerate(value):
                check(s["items"], v, _pointer(path, i))

    check({"type": "object", **schema}, properties, "")
    if not errors:
        return {"valid": True}
    errors.sort(key=lambda e: (_utf16(e["path"]), _utf16(e["code"])))
    return {"valid": False, "errors": errors}


# ---- Exposure dedupe (section 2) ----


def should_expose(seen: set[str], evaluation: dict[str, Any]) -> bool:
    """Is this the first exposure for its actor, flag and session? It adds the key to ``seen``.

    shortcut: ``seen`` has no size limit, upgrade to a bounded set in the RUM core (Phase 24).
    """
    if evaluation["actor"] is None or evaluation["variation"] is None:
        return False
    key = canonical_json([evaluation["actor"], evaluation["flag"], evaluation["session"]])
    if key in seen:
        return False
    seen.add(key)
    return True


# ---- Consent (section 3) ----

_CONSENT: dict[str, tuple[list[str], str]] = {
    "consent": ([], "full"),
    **{k: (["analytics"], "anonymous") for k in ("page_view", "web_vital", "error")},
    **{k: (["analytics"], "drop") for k in ("event", "exposure", "identify", "span", "log")},
    "replay": (["analytics", "replay"], "drop"),
    "marketing": (["marketing"], "drop"),
}


def consent_decision(state: dict[str, Any], kind: str) -> str:
    """``full``, ``anonymous`` or ``drop`` for one kind of record (OBSERVE.md section 3.1)."""
    if kind not in _CONSENT:
        return "drop"
    needs, otherwise = _CONSENT[kind]
    choice = state.get("choice") or {}
    gpc = state.get("gpc") is True

    def granted(category: str) -> bool:
        return choice.get(category) is True and not (category == "marketing" and gpc)

    return "full" if all(granted(c) for c in needs) else otherwise


# ---- Redaction (section 4) ----

# OBSERVE.md section 4.3, in the order that the detectors run.
_DETECTORS: dict[str, re.Pattern[str]] = {
    name: re.compile(source)
    for name, source in {
        "email": r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}",
        "jwt": r"(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*",
        "api_key": r"(?<![A-Za-z0-9_-])(?:(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}"
        r"|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}"
        r"|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9_-]{20,})"
        r"(?![A-Za-z0-9_-])",
        "card": r"(?<![0-9])[0-9](?:[ -]?[0-9]){12,18}(?![0-9])",
        "ipv6": r"(?<![0-9A-Za-z:])(?:(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}"
        r"|(?:[0-9A-Fa-f]{1,4}:){1,7}:|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}"
        r"|(?:[0-9A-Fa-f]{1,4}:){1,5}(?::[0-9A-Fa-f]{1,4}){1,2}"
        r"|(?:[0-9A-Fa-f]{1,4}:){1,4}(?::[0-9A-Fa-f]{1,4}){1,3}"
        r"|(?:[0-9A-Fa-f]{1,4}:){1,3}(?::[0-9A-Fa-f]{1,4}){1,4}"
        r"|(?:[0-9A-Fa-f]{1,4}:){1,2}(?::[0-9A-Fa-f]{1,4}){1,5}"
        r"|[0-9A-Fa-f]{1,4}:(?::[0-9A-Fa-f]{1,4}){1,6})(?![0-9A-Za-z:])",
        "ipv4": r"(?<![0-9.])(?:(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}"
        r"(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])(?![0-9]|\.[0-9])",
        "phone": r"(?<![0-9A-Za-z+])(?:(?:\+[0-9]{1,3}[ .-]?)?(?:\([0-9]{1,4}\)[ .-]?"
        r"|[0-9]{1,4}[ .-])[0-9]{2,4}[ .-][0-9]{3,4}|\+[0-9]{7,15})(?![0-9A-Za-z])",
    }.items()
}

_DROP: Final = object()


def _luhn(text: str) -> bool:
    digits = [int(c) for c in text if c.isascii() and c.isdigit()][::-1]
    total = sum(
        d if i % 2 == 0 else (d * 2 - 9 if d * 2 > 9 else d * 2) for i, d in enumerate(digits)
    )
    return total % 10 == 0


def redact(attributes: dict[str, Any], rules: dict[str, Any]) -> dict[str, Any]:
    """Redacts a dict of attributes (OBSERVE.md section 4.5). Returns a new dict."""
    rule_list: list[dict[str, Any]] = rules.get("redact", [])
    salt = rules.get("salt") or ""
    if any(r["action"] == "hash" for r in rule_list) and not salt:
        raise ValueError("A redaction rule set with a hash rule needs a salt")
    key_rules = [r for r in rule_list if "keys" in r]
    value_rules = [
        (
            r,
            [(re.compile(r["pattern"]), False)]
            if "pattern" in r
            else [(p, n == "card") for n, p in _DETECTORS.items() if n in r["detect"]],
        )
        for r in rule_list
        if "keys" not in r
    ]

    def replace(rule: dict[str, Any], text: str) -> str:
        if rule["action"] == "mask":
            return MASK
        return hmac.new(salt.encode("utf-8"), text.encode("utf-8"), hashlib.sha256).hexdigest()

    def key_rule(key: str) -> dict[str, Any] | None:
        lower = _ascii_lower(key)
        for r in key_rules:
            for k in r["keys"]:
                entry = _ascii_lower(k)
                if lower == entry or lower.endswith(f".{entry}"):
                    return r
        return None

    def text(value: str) -> Any:
        current = value
        for rule, patterns in value_rules:
            for pattern, card in patterns:
                matches = [m for m in pattern.finditer(current) if not card or _luhn(m.group(0))]
                if not matches:
                    continue
                if rule["action"] == "drop":
                    return _DROP
                out, at = "", 0
                for m in matches:
                    out += current[at : m.start()] + replace(rule, m.group(0))
                    at = m.end()
                current = out + current[at:]
        return current

    def walk(value: Any) -> Any:
        if isinstance(value, str):
            return text(value)
        if isinstance(value, list):
            return [v for v in (walk(item) for item in value) if v is not _DROP]
        if isinstance(value, dict):
            return obj(value)
        return value

    def obj(value: dict[str, Any]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for key, v in value.items():
            rule = key_rule(key)
            if rule is not None:
                if rule["action"] != "drop":
                    out[key] = replace(rule, v if isinstance(v, str) else canonical_json(v))
                continue
            result = walk(v)
            if result is not _DROP:
                out[key] = result
        return out

    return obj(attributes)


# ---- Replay masks (section 5) ----

_SELECTOR = re.compile(
    r"([A-Za-z][A-Za-z0-9-]*)?"
    r'((?:#[A-Za-z0-9_-]+|\.[A-Za-z0-9_-]+|\[[A-Za-z0-9_:.-]+(?:="[^"]*")?\])*)'
)
_PART = re.compile(r'#([A-Za-z0-9_-]+)|\.([A-Za-z0-9_-]+)|\[([A-Za-z0-9_:.-]+)(?:="([^"]*)")?\]')


def _matches(selector: str, element: dict[str, Any]) -> bool:
    m = _SELECTOR.fullmatch(selector)
    if m is None or selector == "":
        return False
    tag, parts = m.group(1), m.group(2)
    if tag is not None and _ascii_lower(tag) != _ascii_lower(element["tag"]):
        return False
    attrs: dict[str, str] = element["attrs"]
    for p in _PART.finditer(parts):
        id_, cls, attr, value = p.groups()
        if id_ is not None:
            ok = attrs.get("id") == id_
        elif cls is not None:
            ok = cls in re.split(r"[ \t\n\f\r]+", attrs.get("class", ""))
        else:
            ok = attr in attrs and (value is None or attrs[attr] == value)
        if not ok:
            return False
    return True


def replay_masked(unmask: list[str], path: list[dict[str, Any]]) -> bool:
    """Must replay mask the text and value of the last element of ``path``?"""
    if not path:
        return True
    element = path[-1]
    attrs = element["attrs"]
    if (
        _ascii_lower(element["tag"]) == "input"
        and _ascii_lower(attrs.get("type", "")) == "password"
    ):
        return True
    if attrs.get("autocomplete", "").startswith("cc-"):
        return True
    for e in reversed(path):
        if "data-benchdog-mask" in e["attrs"]:
            return True
        if "data-benchdog-unmask" in e["attrs"] or any(_matches(s, e) for s in unmask):
            return False
    return True


# ---- Issue fingerprints (section 6) ----

_UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")


def _normal_file(file: str) -> str:
    file = re.sub(r"[?#].*\Z", "", file, flags=re.DOTALL)
    file = re.sub(r"\A[A-Za-z][A-Za-z0-9+.-]*://[^/]*", "", file)
    return re.sub(r"[.-][0-9a-f]{8,}(?=\.[^./]+\Z)", "", file, count=1)


def _normal_message(message: str) -> str:
    message = _UUID.sub("<uuid>", message)
    message = re.sub(r"[0-9a-f]{8,}", "<hex>", message)
    return re.sub(r"[0-9]+", "<n>", message)


def fingerprint_text(error: dict[str, Any]) -> str:
    """The text that the fingerprint hashes (OBSERVE.md section 6)."""
    every: list[dict[str, Any]] = error.get("frames") or []
    in_app = [f for f in every if f.get("inApp") is True]
    frames = (in_app or every)[:5]
    lines = [error["type"] if error.get("type") is not None else "Error"]
    if not frames:
        lines.append(_normal_message(error.get("message") or ""))
    for f in frames:
        if f.get("module") is not None:
            where = f["module"]
        else:
            where = _normal_file(f["file"]) if f.get("file") is not None else "?"
        function = f["function"] if f.get("function") is not None else "?"
        lines.append(f"{where}|{function}")
    return "\n".join(lines)


def fingerprint(error: dict[str, Any]) -> str:
    """The lowercase hex SHA-256 of :func:`fingerprint_text`."""
    return hashlib.sha256(fingerprint_text(error).encode("utf-8")).hexdigest()


# ---- Consent defaults and Google Consent Mode v2 (sections 3.3 and 3.4) ----


def initial_consent(mode: str, gpc: bool) -> dict[str, Any]:
    """The state before the user makes a choice."""
    if mode == "opt-in":
        return {"choice": None, "gpc": gpc}
    return {"choice": {"analytics": True, "replay": False, "marketing": not gpc}, "gpc": gpc}


def consent_mode(state: dict[str, Any]) -> dict[str, str]:
    """A consent state as the four keys of Google Consent Mode v2."""
    ads = "granted" if consent_decision(state, "marketing") == "full" else "denied"
    analytics = "granted" if (state.get("choice") or {}).get("analytics") is True else "denied"
    return {
        "ad_personalization": ads,
        "ad_storage": ads,
        "ad_user_data": ads,
        "analytics_storage": analytics,
    }


# ---- Event records (section 8) ----

_SAFE_INTEGER: Final = 2**53 - 1
_IDENTITY: Final = (
    ("actor", "user.id"),
    ("anonymousId", "benchdog.anonymous_id"),
    ("session", "session.id"),
)


def otlp_value(value: Any) -> dict[str, Any]:
    """A JSON value as an OTLP ``AnyValue`` (OBSERVE.md section 8, step 4)."""
    if isinstance(value, str):
        return {"stringValue": value}
    if isinstance(value, bool):
        return {"boolValue": value}
    if isinstance(value, int | float):
        if float(value).is_integer() and abs(value) <= _SAFE_INTEGER:
            return {"intValue": str(int(value))}
        return {"doubleValue": float(value)}
    if isinstance(value, list):
        return {"arrayValue": {"values": [otlp_value(v) for v in value]}}
    if isinstance(value, dict):
        return {"kvlistValue": {"values": otlp_attributes(value)}}
    return {}


def otlp_attributes(mapping: dict[str, Any]) -> list[dict[str, Any]]:
    """A dict as OTLP attributes, sorted by key in UTF-16 code unit order."""
    return [{"key": k, "value": otlp_value(mapping[k])} for k in sorted(mapping, key=_utf16)]


def event_record(event: dict[str, Any]) -> dict[str, Any]:
    """The OTLP log record of an event (OBSERVE.md section 8)."""
    time = datetime.fromisoformat(event["time"].replace("Z", "+00:00"))
    ms = int(time.timestamp()) * 1000 + time.microsecond // 1000
    attributes = dict(event["properties"])
    for field, key in _IDENTITY:
        if event.get(field) is not None:
            attributes[key] = event[field]
    return {
        "timeUnixNano": str(ms * 1_000_000),
        "eventName": event["name"],
        "attributes": otlp_attributes(attributes),
    }


class Tracker:
    """``track()`` for a backend: it checks the event against the schema, redacts the
    properties, makes the event record (OBSERVE.md section 8) and gives it to ``send``."""

    def __init__(
        self,
        send: Callable[[dict[str, Any]], object],
        *,
        schema: dict[str, Any] | None = None,
        rules: dict[str, Any] | None = None,
        identity: Callable[[], dict[str, Any]] | None = None,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self._send = send
        self._schema = schema
        self._rules = rules
        self._identity = identity
        self._clock = clock
        self._rejects: dict[str, int] = {}

    def track(self, name: str, properties: dict[str, Any] | None = None) -> str:
        """Returns ``sent``, or ``rejected`` when the event does not match the schema."""
        props = properties or {}
        if self._schema is not None:
            result = validate_event(self._schema, name, props)
            if not result["valid"]:
                first = result["errors"][0]
                key = f"{name} {first['code']} {first['path']}"
                self._rejects[key] = self._rejects.get(key, 0) + 1
                return "rejected"
        clean = redact(props, self._rules) if self._rules else props
        now = self._clock() if self._clock else datetime.now(UTC)
        identity = self._identity() if self._identity else {}
        self._send(
            event_record(
                {
                    "name": name,
                    "properties": clean,
                    "time": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                    "actor": identity.get("actor"),
                    "anonymousId": identity.get("anonymousId"),
                    "session": identity.get("session"),
                }
            )
        )
        return "sent"

    def track_event(self, event: Any) -> str:
        """Sends an event of a class that ``benchdog events codegen`` wrote."""
        return self.track(event.EVENT_NAME, event.properties())

    def rejects(self) -> dict[str, int]:
        """The count of rejected events, by ``<name> <code> <path>`` of the first error."""
        return dict(self._rejects)
