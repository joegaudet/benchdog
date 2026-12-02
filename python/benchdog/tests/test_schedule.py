from benchdog import MemoryStore
from benchdog.schedule import SCHEDULER_ACTOR, apply_due_schedules
from benchdog.values import parse_time

WHO = {"actor": {"id": "alice"}, "source": "api", "reason": "test"}
NOW = parse_time("2026-06-01T00:00:00Z") or 0.0


def test_writes_the_due_steps_and_keeps_the_later_ones() -> None:
    store = MemoryStore()
    flag = {
        "key": "ramp",
        "schedule": [
            {"at": "2026-07-01T00:00:00Z", "set": {"enabled": False}},
            {"at": "2026-05-01T00:00:00Z", "set": {"gates": {"percentageOfActors": 50}}},
        ],
    }
    store.write("production", {"kind": "putFlag", "flag": flag}, WHO)
    store.write("production", {"kind": "putFlag", "flag": {"key": "plain"}}, WHO)

    assert apply_due_schedules(store, "production", NOW) == ["ramp"]
    assert store.load("production")["flags"]["ramp"] == {
        "key": "ramp",
        "gates": {"percentageOfActors": 50},
        "schedule": [{"at": "2026-07-01T00:00:00Z", "set": {"enabled": False}}],
    }
    entry = store.audit_log("production")[-1]
    assert entry["action"] == "schedule.apply"
    assert entry["actor"] == SCHEDULER_ACTOR
    assert entry["source"] == "worker"
    assert entry["reason"] == "Scheduled change at 2026-05-01T00:00:00Z"
    assert apply_due_schedules(store, "production", NOW) == []
