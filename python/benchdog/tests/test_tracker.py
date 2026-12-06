from datetime import UTC, datetime
from typing import Any

import pytest
from benchdog_events import CheckoutCompleted

from benchdog.observe import Tracker

SCHEMA = {
    "events": {
        "checkout.completed": {
            "properties": {"order_id": {"type": "string"}},
            "required": ["order_id"],
        }
    }
}


def clock() -> datetime:
    return datetime(2026, 12, 3, 10, tzinfo=UTC)


def keys(record: dict[str, Any]) -> list[str]:
    return [a["key"] for a in record["attributes"]]


def test_sends_an_event_record_with_the_identity() -> None:
    sent: list[dict[str, Any]] = []
    tracker = Tracker(
        sent.append,
        clock=clock,
        identity=lambda: {"actor": "user:1", "anonymousId": None, "session": None},
    )
    assert tracker.track("checkout.completed", {"order_id": "o-1"}) == "sent"
    assert [(r["eventName"], r["timeUnixNano"], keys(r)) for r in sent] == [
        ("checkout.completed", "1796292000000000000", ["order_id", "user.id"])
    ]


def test_checks_the_schema_and_counts_the_rejects() -> None:
    sent: list[dict[str, Any]] = []
    tracker = Tracker(sent.append, schema=SCHEMA, clock=clock)
    assert tracker.track("checkout.completed", {}) == "rejected"
    assert tracker.track("other") == "rejected"
    assert sent == []
    assert tracker.rejects() == {
        "checkout.completed REQUIRED /order_id": 1,
        "other UNKNOWN_EVENT ": 1,
    }


def test_redacts_the_properties() -> None:
    sent: list[dict[str, Any]] = []
    rules = {"redact": [{"id": "k", "keys": ["email"], "action": "drop"}]}
    tracker = Tracker(sent.append, rules=rules, clock=clock)
    tracker.track("signup", {"email": "a@b.co", "plan": "pro"})
    assert keys(sent[0]) == ["plan"]


def test_sends_an_event_of_a_generated_class() -> None:
    sent: list[dict[str, Any]] = []
    tracker = Tracker(sent.append, clock=clock)
    assert tracker.track_event(CheckoutCompleted(order_id="o-1", total=2, plan="pro")) == "sent"
    assert [(r["eventName"], keys(r)) for r in sent] == [
        ("checkout.completed", ["order_id", "plan", "total"])
    ]


def test_a_generated_class_needs_the_required_properties() -> None:
    arguments: dict[str, Any] = {"total": 2}
    with pytest.raises(TypeError, match="order_id"):
        CheckoutCompleted(**arguments)
