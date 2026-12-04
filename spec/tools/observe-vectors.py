"""Writes vectors/observe/*.json (OBSERVE.md section 9).

The expected results are written by hand here. Only the hashes are computed, with Python's hmac
and hashlib modules, not with a Benchdog core. The TypeScript, Ruby and Python cores must give
the same results with their own code.

    python3.11 spec/tools/observe-vectors.py   (Python 3.11 or later)
"""

import hashlib
import hmac
import json
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "vectors" / "observe"
SALT = "s3cret"
MASK = "[REDACTED]"


def h(text: str, salt: str = SALT) -> str:
    """OBSERVE.md section 4.2."""
    return hmac.new(salt.encode("utf-8"), text.encode("utf-8"), hashlib.sha256).hexdigest()


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def write(name: str, doc: dict) -> None:
    (OUT / name).write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n")


# Section 1: typed events.
EVENTS = {
    "events": {
        "checkout.completed": {
            "description": "The user paid for an order.",
            "properties": {
                "order_id": {"type": "string"},
                "total": {"type": "number"},
                "items": {"type": "array", "items": {"type": "integer"}},
                "plan": {"enum": ["free", "pro"]},
                "level": {"enum": [1, "x", None]},
                "coupon": {"type": ["string", "null"]},
                "address": {
                    "type": "object",
                    "properties": {"city": {"type": "string"}},
                    "required": ["city"],
                    "additionalProperties": False,
                },
                "a/b~c": {"type": "boolean"},
            },
            "required": ["order_id", "total"],
            "additionalProperties": False,
        },
        "page.opened": {},
    }
}
OK = {"order_id": "o-1", "total": 10.5}


def err(*pairs: tuple[str, str]) -> dict:
    return {"valid": False, "errors": [{"path": p, "code": c} for p, c in pairs]}


VALID = {"valid": True}
write(
    "events.json",
    {
        "description": "validateEvent(schema, name, properties) (OBSERVE.md section 1).",
        "schema": EVENTS,
        "cases": [
            {
                "name": "all properties",
                "event": "checkout.completed",
                "properties": {
                    **OK,
                    "items": [1, 2],
                    "plan": "pro",
                    "level": "x",
                    "coupon": "SPRING",
                    "address": {"city": "Paris"},
                    "a/b~c": True,
                },
                "expect": VALID,
            },
            {
                "name": "an integer with a .0 and a null in a type list",
                "event": "checkout.completed",
                "properties": {"order_id": "o-1", "total": 10, "items": [2.0], "coupon": None},
                "expect": VALID,
            },
            {
                "name": "1.0 is equal to the enum item 1, and null is an enum item",
                "event": "checkout.completed",
                "properties": {**OK, "level": 1.0},
                "expect": VALID,
            },
            {
                "name": "an unknown event",
                "event": "checkout.started",
                "properties": {},
                "expect": err(("", "UNKNOWN_EVENT")),
            },
            {
                "name": "missing required properties",
                "event": "checkout.completed",
                "properties": {"plan": "free"},
                "expect": err(("/order_id", "REQUIRED"), ("/total", "REQUIRED")),
            },
            {
                "name": "wrong types, sorted by path",
                "event": "checkout.completed",
                "properties": {
                    "order_id": "o-1",
                    "total": "10",
                    "items": [1, 1.5, True],
                    "coupon": 5,
                },
                "expect": err(
                    ("/coupon", "TYPE"),
                    ("/items/1", "TYPE"),
                    ("/items/2", "TYPE"),
                    ("/total", "TYPE"),
                ),
            },
            {
                "name": "a boolean is not a number",
                "event": "checkout.completed",
                "properties": {"order_id": "o-1", "total": True},
                "expect": err(("/total", "TYPE")),
            },
            {
                "name": "a value that is not in the enum",
                "event": "checkout.completed",
                "properties": {**OK, "plan": "team"},
                "expect": err(("/plan", "ENUM")),
            },
            {
                "name": "true is not equal to the enum item 1",
                "event": "checkout.completed",
                "properties": {**OK, "level": True},
                "expect": err(("/level", "ENUM")),
            },
            {
                "name": "an additional property",
                "event": "checkout.completed",
                "properties": {**OK, "extra": 1},
                "expect": err(("/extra", "ADDITIONAL")),
            },
            {
                "name": "a nested object with no required property",
                "event": "checkout.completed",
                "properties": {**OK, "address": {}},
                "expect": err(("/address/city", "REQUIRED")),
            },
            {
                "name": "a nested object with a wrong type and an additional property",
                "event": "checkout.completed",
                "properties": {**OK, "address": {"city": 1, "zip": "75001"}},
                "expect": err(("/address/city", "TYPE"), ("/address/zip", "ADDITIONAL")),
            },
            {
                "name": "a nested value that is not an object",
                "event": "checkout.completed",
                "properties": {**OK, "address": "Paris"},
                "expect": err(("/address", "TYPE")),
            },
            {
                "name": "a name with / and ~ in the path",
                "event": "checkout.completed",
                "properties": {**OK, "a/b~c": "yes"},
                "expect": err(("/a~1b~0c", "TYPE")),
            },
            {
                "name": "an empty schema lets any property through",
                "event": "page.opened",
                "properties": {"anything": [1, {"a": None}]},
                "expect": VALID,
            },
            {
                "name": "properties that are not an object",
                "event": "page.opened",
                "properties": [],
                "expect": err(("", "TYPE")),
            },
        ],
    },
)


# Section 2: exposure dedupe.
def ev(actor: str | None, flag: str, session: str | None, variation: str | None) -> dict:
    return {"actor": actor, "flag": flag, "session": session, "variation": variation}


write(
    "exposure.json",
    {
        "description": "shouldExpose(seen, evaluation), with a new seen set for each case "
        "(OBSERVE.md section 2).",
        "cases": [
            {
                "name": "one exposure for each actor, flag and session",
                "evaluations": [
                    ev("user:1", "theme", "s1", "ocean"),
                    ev("user:1", "theme", "s1", "ocean"),
                    ev("user:1", "theme", "s1", "forest"),
                    ev("user:1", "theme", "s2", "ocean"),
                    ev("user:2", "theme", "s1", "ocean"),
                    ev("user:1", "checkout", "s1", "on"),
                ],
                "expose": [True, False, False, True, True, True],
            },
            {
                "name": "no actor or no variation gives no exposure",
                "evaluations": [
                    ev(None, "theme", "s1", "ocean"),
                    ev("user:1", "theme", "s1", None),
                    ev("user:1", "theme", "s1", "ocean"),
                ],
                "expose": [False, False, True],
            },
            {
                "name": "a null session is not the empty session",
                "evaluations": [
                    ev("user:1", "theme", None, "ocean"),
                    ev("user:1", "theme", None, "ocean"),
                    ev("user:1", "theme", "", "ocean"),
                ],
                "expose": [True, False, True],
            },
            {
                "name": "a : in an ID does not make two keys equal",
                "evaluations": [
                    ev("user:1", "a", None, "on"),
                    ev("user", "1:a", None, "on"),
                ],
                "expose": [True, True],
            },
        ],
    },
)


# Section 3: consent.
NONE = {"choice": None, "gpc": False}
ALL = {"choice": {"analytics": True, "replay": True, "marketing": True}, "gpc": False}
ALL_GPC = {**ALL, "gpc": True}
ANALYTICS = {"choice": {"analytics": True, "replay": False, "marketing": False}, "gpc": False}
REPLAY_ONLY = {"choice": {"replay": True}, "gpc": False}
MARKETING_ONLY = {"choice": {"analytics": False, "replay": False, "marketing": True}, "gpc": False}

consent_cases = []
table = {
    "consent": ("full", "full", "full", "full", "full", "full"),
    "page_view": ("anonymous", "full", "full", "anonymous", "anonymous", "full"),
    "web_vital": ("anonymous", "full", "full", "anonymous", "anonymous", "full"),
    "error": ("anonymous", "full", "full", "anonymous", "anonymous", "full"),
    "event": ("drop", "full", "full", "drop", "drop", "full"),
    "exposure": ("drop", "full", "full", "drop", "drop", "full"),
    "identify": ("drop", "full", "full", "drop", "drop", "full"),
    "span": ("drop", "full", "full", "drop", "drop", "full"),
    "log": ("drop", "full", "full", "drop", "drop", "full"),
    "replay": ("drop", "full", "drop", "drop", "drop", "full"),
    "marketing": ("drop", "full", "drop", "drop", "full", "drop"),
    "pixel": ("drop", "drop", "drop", "drop", "drop", "drop"),
}
states = [
    ("no choice", NONE),
    ("all granted", ALL),
    ("analytics only", ANALYTICS),
    ("replay without analytics", REPLAY_ONLY),
    ("marketing only", MARKETING_ONLY),
    ("all granted with GPC", ALL_GPC),
]
for kind, decisions in table.items():
    for (label, state), decision in zip(states, decisions, strict=True):
        consent_cases.append(
            {"name": f"{kind}, {label}", "state": state, "kind": kind, "expect": decision}
        )
write(
    "consent.json",
    {
        "description": "consentDecision(state, kind) (OBSERVE.md section 3).",
        "cases": consent_cases,
    },
)


# Section 4: redaction.
def rule(rid: str, action: str, **matcher: object) -> dict:
    return {"id": rid, **matcher, "action": action}


def detect(action: str, *names: str) -> dict:
    return {"salt": SALT, "redact": [rule("r", action, detect=list(names))]}


JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl"
GH = "ghp_0123456789abcdefghijklmnopqrstuvwxyz"
write(
    "redact.json",
    {
        "description": "redact(attributes, rules) (OBSERVE.md section 4). The hashes are "
        "HMAC-SHA256 hex with the rule set's salt.",
        "cases": [
            {
                "name": "a key denylist drops keys, in any case and after a dot",
                "rules": {"redact": [rule("k", "drop", keys=["password", "Token"])]},
                "input": {
                    "user": "joe",
                    "password": "hunter2",
                    "TOKEN": "abc",
                    "user.password": "x",
                    "password_hint": "pet",
                },
                "output": {"user": "joe", "password_hint": "pet"},
            },
            {
                "name": "a key mask replaces a value of any type",
                "rules": {"redact": [rule("k", "mask", keys=["card"])]},
                "input": {"card": {"number": 1}, "list": [1]},
                "output": {"card": MASK, "list": [1]},
            },
            {
                "name": "a key hash uses the string, or else the canonical JSON",
                "rules": {"salt": SALT, "redact": [rule("k", "hash", keys=["user.id", "amount"])]},
                "input": {"user.id": "u:42", "amount": 1.0, "nested": {"user.id": 7}},
                "output": {"user.id": h("u:42"), "amount": h("1"), "nested": {"user.id": h("7")}},
            },
            {
                "name": "key rules apply inside nested objects and arrays",
                "rules": {"redact": [rule("k", "drop", keys=["secret"])]},
                "input": {"a": {"secret": 1, "b": [{"secret": 2, "c": 3}]}},
                "output": {"a": {"b": [{"c": 3}]}},
            },
            {
                "name": "email mask replaces each match only",
                "rules": detect("mask", "email"),
                "input": {
                    "msg": "Mail joe@example.com or ann.lee+x@mail.example.co.uk now",
                    "n": 5,
                    "ok": True,
                    "none": None,
                },
                "output": {"msg": f"Mail {MASK} or {MASK} now", "n": 5, "ok": True, "none": None},
            },
            {
                "name": "email hash uses the matched text as it is",
                "rules": detect("hash", "email"),
                "input": {"to": "To: Joe@Example.com"},
                "output": {"to": f"To: {h('Joe@Example.com')}"},
            },
            {
                "name": "a value drop removes the key or the array item",
                "rules": detect("drop", "email"),
                "input": {"to": "joe@example.com", "list": ["a", "b@example.com", "c"], "k": "no"},
                "output": {"list": ["a", "c"], "k": "no"},
            },
            {
                "name": "card numbers must pass the Luhn check",
                "rules": detect("mask", "card"),
                "input": {
                    "a": "pay 4111 1111 1111 1111 ok",
                    "b": "4111-1111-1111-1112",
                    "c": "378282246310005",
                    "d": "order 12345678901234567890",
                    "e": "5555555555554444",
                },
                "output": {
                    "a": f"pay {MASK} ok",
                    "b": "4111-1111-1111-1112",
                    "c": MASK,
                    "d": "order 12345678901234567890",
                    "e": MASK,
                },
            },
            {
                "name": "jwt",
                "rules": detect("mask", "jwt"),
                "input": {"authorization": f"Bearer {JWT}", "other": "eyJ.eyJ"},
                "output": {"authorization": f"Bearer {MASK}", "other": "eyJ.eyJ"},
            },
            {
                "name": "api key shapes",
                "rules": detect("mask", "api_key"),
                "input": {
                    "stripe": "key sk_live_abcdefghijklmnop1234 end",
                    "aws": "AKIAABCDEFGHIJKLMNOP",
                    "github": GH,
                    "anthropic": "sk-ant-api03-abcdefghijklmnopqrstu",
                    "short": "sk_live_short",
                    "longer": "AKIAABCDEFGHIJKLMNOPQ",
                },
                "output": {
                    "stripe": f"key {MASK} end",
                    "aws": MASK,
                    "github": MASK,
                    "anthropic": MASK,
                    "short": "sk_live_short",
                    "longer": "AKIAABCDEFGHIJKLMNOPQ",
                },
            },
            {
                "name": "ipv4",
                "rules": detect("mask", "ipv4"),
                "input": {"msg": "from 10.0.0.1, not 256.1.1.1 or 1.2.3.4.5, at 192.168.1.255."},
                "output": {"msg": f"from {MASK}, not 256.1.1.1 or 1.2.3.4.5, at {MASK}."},
            },
            {
                "name": "ipv6",
                "rules": detect("mask", "ipv6"),
                "input": {"msg": "a 2001:db8:85a3:0:0:8a2e:370:7334 b fe80::1 c Foo::Bar d ::1"},
                "output": {"msg": f"a {MASK} b {MASK} c Foo::Bar d ::1"},
            },
            {
                "name": "phone",
                "rules": detect("mask", "phone"),
                "input": {
                    "msg": "call +1 (555) 123-4567 or 555.123.4567 or +442079460958, "
                    "on 2026-12-03 at 10:30"
                },
                "output": {"msg": f"call {MASK} or {MASK} or {MASK}, on 2026-12-03 at 10:30"},
            },
            {
                "name": "detectors run in the table order, so a card is not a phone",
                "rules": detect("hash", "phone", "card"),
                "input": {"a": "card 4111 1111 1111 1111", "b": "id 1234 5678 9012 3456"},
                "output": {
                    "a": f"card {h('4111 1111 1111 1111')}",
                    "b": f"id {h('1234 5678 9012')} 3456",
                },
            },
            {
                "name": "a custom pattern",
                "rules": {"salt": SALT, "redact": [rule("p", "hash", pattern="ORD-[0-9]{6}")]},
                "input": {"msg": "orders ORD-123456 and ORD-654321"},
                "output": {"msg": f"orders {h('ORD-123456')} and {h('ORD-654321')}"},
            },
            {
                "name": "a custom pattern with an escape",
                "rules": {"redact": [rule("p", "mask", pattern=r"ID\([0-9]+\)")]},
                "input": {"msg": "see ID(42) and ID() and ID(7)"},
                "output": {"msg": f"see {MASK} and ID() and {MASK}"},
            },
            {
                "name": "a key rule wins over an earlier value rule",
                "rules": {
                    "salt": SALT,
                    "redact": [
                        rule("v", "mask", detect=["email"]),
                        rule("k", "hash", keys=["email"]),
                    ],
                },
                "input": {"email": "joe@example.com", "note": "joe@example.com"},
                "output": {"email": h("joe@example.com"), "note": MASK},
            },
            {
                "name": "a later value rule sees the result of an earlier one",
                "rules": {
                    "salt": SALT,
                    "redact": [
                        rule("v", "hash", detect=["email"]),
                        rule("p", "mask", pattern="[0-9a-f]{64}"),
                    ],
                },
                "input": {"to": "to joe@example.com"},
                "output": {"to": f"to {MASK}"},
            },
            {
                "name": "a salt changes the hash",
                "rules": {"salt": "other", "redact": [rule("k", "hash", keys=["id"])]},
                "input": {"id": "u:42"},
                "output": {"id": h("u:42", "other")},
            },
            {
                "name": "a hash rule with no salt is an error",
                "rules": {"redact": [rule("k", "hash", keys=["id"])]},
                "input": {"id": "u:42"},
                "error": True,
            },
        ],
    },
)


# Section 5: replay masks.
def el(tag: str, **attrs: str) -> dict:
    return {"tag": tag, "attrs": {k.replace("_", "-"): v for k, v in attrs.items()}}


UNMASK = [
    "[data-test-price]",
    "#cart-total",
    "nav.main",
    'section[data-zone="public"]',
    "div > i",
    "SPAN",
]
BODY = el("body")
replay_cases = [
    ("text is masked by default", [BODY, el("div"), el("p")], True),
    ("an attribute selector unmasks", [BODY, el("div", data_test_price="")], False),
    ("an unmasked element unmasks its children", [BODY, el("div", data_test_price="1"), el("b")], False),
    ("an id selector", [BODY, el("div", id="cart-total"), el("em")], False),
    ("a tag and a class", [BODY, el("nav", **{"class": "top  main"})], False),
    ("a class must match all of the name", [BODY, el("nav", **{"class": "mainx"})], True),
    ("a tag and an attribute value", [BODY, el("section", data_zone="public")], False),
    ("an attribute value must be equal", [BODY, el("section", data_zone="private")], True),
    ("the tag must match", [BODY, el("div", data_zone="public")], True),
    ("a tag compares in ASCII lowercase", [BODY, el("span")], False),
    ("a selector outside the subset matches nothing", [BODY, el("div"), el("i")], True),
    ("data-benchdog-unmask unmasks", [BODY, el("div", data_benchdog_unmask=""), el("p")], False),
    (
        "data-benchdog-mask masks a part of an unmasked element",
        [BODY, el("div", data_benchdog_unmask=""), el("p", data_benchdog_mask=""), el("b")],
        True,
    ),
    (
        "the nearest marked element wins",
        [BODY, el("div", data_benchdog_mask=""), el("p", data_test_price="")],
        False,
    ),
    (
        "a password input stays masked",
        [BODY, el("form", data_benchdog_unmask=""), el("input", type="PASSWORD")],
        True,
    ),
    (
        "a card input stays masked",
        [BODY, el("form", data_benchdog_unmask=""), el("input", autocomplete="cc-number")],
        True,
    ),
    (
        "a text input in an unmasked element shows",
        [BODY, el("form", data_benchdog_unmask=""), el("input", type="text")],
        False,
    ),
]
write(
    "replay.json",
    {
        "description": "replayMasked(unmask, path) (OBSERVE.md section 5). The path starts at "
        "the root.",
        "unmask": UNMASK,
        "cases": [{"name": n, "path": p, "masked": m} for n, p, m in replay_cases],
    },
)


# Section 6: issue fingerprints.
def fp(name: str, error: dict, text: str) -> dict:
    return {"name": name, "error": error, "text": text, "fingerprint": sha(text)}


six = [{"function": f"f{i}", "module": "app", "inApp": True} for i in range(6)]
write(
    "fingerprint.json",
    {
        "description": "fingerprintText(error) and fingerprint(error) = SHA-256 hex of the text "
        "(OBSERVE.md section 6).",
        "cases": [
            fp(
                "in-app frames, with the file in its normal form",
                {
                    "type": "TypeError",
                    "message": "Cannot read properties of undefined (reading 'id')",
                    "frames": [
                        {
                            "function": "renderCart",
                            "file": "https://shop.example/assets/app-3f9a2c1d.js?v=2#x",
                            "line": 10,
                            "column": 4,
                            "inApp": True,
                        },
                        {"function": "flush", "module": "rsvp", "inApp": False},
                        {"function": "main", "file": "/assets/app-3f9a2c1d.js", "inApp": True},
                    ],
                },
                "TypeError\n/assets/app.js|renderCart\n/assets/app.js|main",
            ),
            fp(
                "the message does not change the fingerprint when there are frames",
                {
                    "type": "TypeError",
                    "message": "another message",
                    "frames": [
                        {
                            "function": "renderCart",
                            "file": "http://localhost:4200/assets/app.js",
                            "line": 99,
                            "inApp": True,
                        },
                        {"function": "main", "file": "/assets/app-0a1b2c3d4e.js", "inApp": True},
                    ],
                },
                "TypeError\n/assets/app.js|renderCart\n/assets/app.js|main",
            ),
            fp(
                "no in-app frames uses all frames, and missing parts are ?",
                {"frames": [{"module": "rsvp", "function": "flush"}, {}]},
                "Error\nrsvp|flush\n?|?",
            ),
            fp(
                "only the first 5 in-app frames",
                {"type": "RuntimeError", "frames": six},
                "RuntimeError\napp|f0\napp|f1\napp|f2\napp|f3\napp|f4",
            ),
            fp(
                "module comes before file",
                {
                    "type": "ValueError",
                    "frames": [
                        {
                            "module": "app.models.user",
                            "file": "/srv/app/models/user.py",
                            "function": "save",
                            "inApp": True,
                        }
                    ],
                },
                "ValueError\napp.models.user|save",
            ),
            fp(
                "file forms that keep their hash",
                {
                    "type": "Error",
                    "frames": [
                        {"file": "/js/vendor.ABCDEF12.js", "function": "a", "inApp": True},
                        {"file": "/js/chunk.0a1b2c3d.min.js", "function": "b", "inApp": True},
                        {"file": "webpack:///src/app.ts", "function": "c", "inApp": True},
                        {"file": "/js/vendor.0a1b2c3d.js", "function": "d", "inApp": True},
                    ],
                },
                "Error\n/js/vendor.ABCDEF12.js|a\n/js/chunk.0a1b2c3d.min.js|b\n/src/app.ts|c\n"
                "/js/vendor.js|d",
            ),
            fp(
                "no frames uses the message in its normal form",
                {
                    "type": "KeyError",
                    "message": "User 1234 not found in 550e8400-e29b-41d4-a716-446655440000 "
                    "at deadbeef01",
                    "frames": [],
                },
                "KeyError\nUser <n> not found in <uuid> at <hex>",
            ),
            fp("no frames and no message", {"type": "Error"}, "Error\n"),
        ],
    },
)


# Section 7: the rules in the client payload.
FLAG_SET = {
    "environment": "production",
    "segments": {},
    "flags": {
        "new-checkout": {
            "key": "new-checkout",
            "tags": ["client"],
            "gates": {"actors": ["user:1"]},
        },
        "server-only": {"key": "server-only", "gates": {"boolean": True}},
    },
}
RULES = {
    "salt": SALT,
    "redact": [rule("secrets", "drop", keys=["password"])],
    "unmask": ["[data-test-price]"],
}
PAYLOAD = {
    "environment": "production",
    "generatedAt": "2026-12-01T12:00:00Z",
    "flags": {"new-checkout": {"value": True, "variation": "on"}},
}
write(
    "payload.json",
    {
        "description": "The client payload with and without the Observe rules (OBSERVE.md "
        "section 7).",
        "flagSet": FLAG_SET,
        "now": "2026-12-01T12:00:00Z",
        "cases": [
            {
                "name": "with rules",
                "context": {"actor": {"id": "user:1"}},
                "rules": RULES,
                "expect": {**PAYLOAD, "rules": RULES},
            },
            {
                "name": "with no rules",
                "context": {"actor": {"id": "user:1"}},
                "expect": PAYLOAD,
            },
        ],
    },
)


# Section 8: event records.
T = "2026-12-03T10:00:00.250Z"
T_NS = "1796292000250000000"


def s(value: str) -> dict:
    return {"stringValue": value}


def kv(key: str, value: dict) -> dict:
    return {"key": key, "value": value}


def track(name: str, properties: object, actor=None, anonymous=None, session=None, time=T) -> dict:
    return {
        "name": name,
        "properties": properties,
        "time": time,
        "actor": actor,
        "anonymousId": anonymous,
        "session": session,
    }


write(
    "track.json",
    {
        "description": "eventRecord(event): the OTLP log record of an event (OBSERVE.md section 8).",
        "cases": [
            {
                "name": "the example of the spec",
                "event": track(
                    "checkout.completed", {"order_id": "o-1", "total": 10.5}, "user:42", None, "s-1"
                ),
                "expect": {
                    "timeUnixNano": T_NS,
                    "eventName": "checkout.completed",
                    "attributes": [
                        kv("order_id", s("o-1")),
                        kv("session.id", s("s-1")),
                        kv("total", {"doubleValue": 10.5}),
                        kv("user.id", s("user:42")),
                    ],
                },
            },
            {
                "name": "no properties and no identity",
                "event": track("page.opened", {}, time="2026-12-03T10:00:00Z"),
                "expect": {
                    "timeUnixNano": "1796292000000000000",
                    "eventName": "page.opened",
                    "attributes": [],
                },
            },
            {
                "name": "each value type",
                "event": track(
                    "all.types",
                    {
                        "s": "x",
                        "t": True,
                        "f": False,
                        "i": 42,
                        "whole": 1.0,
                        "neg": -7,
                        "d": 0.5,
                        "big": 9007199254740992,
                        "n": None,
                        "list": [1, "a", None],
                        "obj": {"b": 2, "a": {"c": False}},
                    },
                ),
                "expect": {
                    "timeUnixNano": T_NS,
                    "eventName": "all.types",
                    "attributes": [
                        kv("big", {"doubleValue": 9007199254740992}),
                        kv("d", {"doubleValue": 0.5}),
                        kv("f", {"boolValue": False}),
                        kv("i", {"intValue": "42"}),
                        kv(
                            "list",
                            {"arrayValue": {"values": [{"intValue": "1"}, s("a"), {}]}},
                        ),
                        kv("n", {}),
                        kv("neg", {"intValue": "-7"}),
                        kv(
                            "obj",
                            {
                                "kvlistValue": {
                                    "values": [
                                        kv("a", {"kvlistValue": {"values": [kv("c", {"boolValue": False})]}}),
                                        kv("b", {"intValue": "2"}),
                                    ]
                                }
                            },
                        ),
                        kv("s", s("x")),
                        kv("t", {"boolValue": True}),
                        kv("whole", {"intValue": "1"}),
                    ],
                },
            },
            {
                "name": "an identity attribute replaces a property with the same key",
                "event": track(
                    "login",
                    {"user.id": "fake", "session.id": 3, "plan": "pro"},
                    "user:1",
                    "anon-9",
                    "s-2",
                ),
                "expect": {
                    "timeUnixNano": T_NS,
                    "eventName": "login",
                    "attributes": [
                        kv("benchdog.anonymous_id", s("anon-9")),
                        kv("plan", s("pro")),
                        kv("session.id", s("s-2")),
                        kv("user.id", s("user:1")),
                    ],
                },
            },
            {
                "name": "a null identity keeps the property",
                "event": track("login", {"user.id": "from-app"}, None, "anon-1", None),
                "expect": {
                    "timeUnixNano": T_NS,
                    "eventName": "login",
                    "attributes": [
                        kv("benchdog.anonymous_id", s("anon-1")),
                        kv("user.id", s("from-app")),
                    ],
                },
            },
            {
                "name": "keys sort in UTF-16 code unit order",
                "event": track("sort", {"b": 1, "B": 2, "a.z": 3, "a": 4, "é": 5, "~": 6}),
                "expect": {
                    "timeUnixNano": T_NS,
                    "eventName": "sort",
                    "attributes": [
                        kv("B", {"intValue": "2"}),
                        kv("a", {"intValue": "4"}),
                        kv("a.z", {"intValue": "3"}),
                        kv("b", {"intValue": "1"}),
                        kv("~", {"intValue": "6"}),
                        kv("é", {"intValue": "5"}),
                    ],
                },
            },
        ],
    },
)


# Sections 3.3 and 3.4: consent defaults and Google Consent Mode v2.
def gcm(analytics: str, ads: str) -> dict:
    return {
        "ad_personalization": ads,
        "ad_storage": ads,
        "ad_user_data": ads,
        "analytics_storage": analytics,
    }


G, D = "granted", "denied"
write(
    "consent-mode.json",
    {
        "description": "initialConsent(mode, gpc) and consentMode(state) (OBSERVE.md sections "
        "3.3 and 3.4).",
        "initial": [
            {"name": "opt-in", "mode": "opt-in", "gpc": False, "expect": {"choice": None, "gpc": False}},
            {"name": "opt-in with GPC", "mode": "opt-in", "gpc": True, "expect": {"choice": None, "gpc": True}},
            {
                "name": "opt-out",
                "mode": "opt-out",
                "gpc": False,
                "expect": {
                    "choice": {"analytics": True, "replay": False, "marketing": True},
                    "gpc": False,
                },
            },
            {
                "name": "opt-out with GPC",
                "mode": "opt-out",
                "gpc": True,
                "expect": {
                    "choice": {"analytics": True, "replay": False, "marketing": False},
                    "gpc": True,
                },
            },
        ],
        "cases": [
            {"name": "no choice", "state": NONE, "expect": gcm(D, D)},
            {"name": "analytics only", "state": ANALYTICS, "expect": gcm(G, D)},
            {"name": "all granted", "state": ALL, "expect": gcm(G, G)},
            {"name": "GPC refuses the ad keys", "state": ALL_GPC, "expect": gcm(G, D)},
            {"name": "marketing without analytics", "state": MARKETING_ONLY, "expect": gcm(D, G)},
        ],
    },
)
