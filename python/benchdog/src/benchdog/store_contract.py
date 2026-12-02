"""The store contract (``packages/store-tests`` in TypeScript), as plain cases for pytest.

Each case takes a store with no data. Run each one against your store::

    @pytest.mark.parametrize("case", STORE_CONTRACT, ids=lambda case: case.__name__)
    def test_store(case: StoreCase) -> None:
        case(MyStore())
"""

import copy
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from .audit import verify_chain
from .store import FlagStore, NotFoundError

WHO: dict[str, Any] = {"actor": {"id": "user:42", "name": "Zoë"}, "source": "api", "reason": "test"}

StoreCase = Callable[[FlagStore], None]


def writes_a_change_and_an_audit_entry_in_one_step(store: FlagStore) -> None:
    store.write("e", {"kind": "putFlag", "flag": {"key": "a"}}, WHO)
    store.write("e", {"kind": "putFlag", "flag": {"key": "a", "gates": {"boolean": True}}}, WHO)
    assert store.load("e")["flags"] == {"a": {"key": "a", "gates": {"boolean": True}}}
    log = store.audit_log("e")
    assert [(x["seq"], x["action"], x["flag"]) for x in log] == [
        (1, "flag.create", "a"),
        (2, "flag.update", "a"),
    ]
    assert log[0]["actor"] == WHO["actor"]
    assert log[1]["before"] == {"key": "a"}
    assert verify_chain(log) == {"valid": True}


def gives_an_empty_flag_set_for_an_unknown_environment(store: FlagStore) -> None:
    flag_set = store.load("e")
    assert flag_set["flags"] == {}
    assert flag_set.get("segments", {}) == {}


def keeps_each_environment_apart(store: FlagStore) -> None:
    store.write("a", {"kind": "putFlag", "flag": {"key": "x"}}, WHO)
    assert store.load("b")["flags"] == {}
    assert store.audit_log("b") == []


def changes_the_version_on_each_write(store: FlagStore) -> None:
    v0 = store.version("e")
    store.write("e", {"kind": "putFlag", "flag": {"key": "a"}}, WHO)
    v1 = store.version("e")
    store.write("e", {"kind": "deleteFlag", "key": "a"}, WHO)
    assert len({v0, v1, store.version("e")}) == 3


def refuses_to_delete_a_flag_that_does_not_exist(store: FlagStore) -> None:
    try:
        store.write("e", {"kind": "deleteFlag", "key": "nope"}, WHO)
    except NotFoundError:
        pass
    else:
        raise AssertionError("The write did not raise NotFoundError")
    assert store.audit_log("e") == []


def gives_copies(store: FlagStore) -> None:
    store.write("e", {"kind": "putFlag", "flag": {"key": "a"}}, WHO)
    store.load("e")["flags"]["a"]["enabled"] = False
    assert "enabled" not in store.load("e")["flags"]["a"]


def stores_segments(store: FlagStore) -> None:
    expression = {"Equal": [{"Property": "plan"}, "pro"]}
    store.write("e", {"kind": "putSegment", "name": "pro", "expression": expression}, WHO)
    assert store.load("e")["segments"] == {"pro": expression}
    store.write("e", {"kind": "deleteSegment", "name": "pro"}, WHO)
    assert store.load("e").get("segments", {}) == {}
    assert [(x["action"], x["segment"]) for x in store.audit_log("e")] == [
        ("segment.create", "pro"),
        ("segment.delete", "pro"),
    ]


def keeps_every_field_of_a_large_flag(store: FlagStore) -> None:
    flag = {
        "key": "theme",
        "type": "object",
        "variations": [
            {
                "key": "a",
                "value": {
                    "label": "Zoë 🚩",
                    "columns": 2,
                    "ratio": 0.333,
                    "list": [1, "two", None],
                },
            },
            {"key": "b", "value": {"long": "x" * 20_000}},
        ],
        "offVariation": "a",
        "onVariation": "b",
        "gates": {"actors": [f"user:{i}" for i in range(500)], "percentageOfActors": 33.333},
        "rules": [
            {
                "id": "r",
                "expression": {"Segment": "pro"},
                "serve": {"rollout": [{"variation": "a", "weight": 100}]},
            }
        ],
        "schedule": [{"at": "2026-01-01T00:00:00Z", "set": {"enabled": False}}],
        "tags": ["client"],
    }
    store.write("e", {"kind": "putFlag", "flag": copy.deepcopy(flag)}, WHO)
    assert store.load("e")["flags"]["theme"] == flag
    assert store.audit_log("e")[0]["after"] == flag


def gives_a_gapless_valid_chain_under_concurrent_writes(store: FlagStore) -> None:
    def put(i: int) -> None:
        store.write("e", {"kind": "putFlag", "flag": {"key": f"f{i}"}}, WHO)

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(put, range(8)))
    log = store.audit_log("e")
    assert [x["seq"] for x in log] == list(range(1, 9))
    assert verify_chain(log) == {"valid": True}
    assert sorted(store.load("e")["flags"]) == [f"f{i}" for i in range(8)]


STORE_CONTRACT: list[StoreCase] = [
    writes_a_change_and_an_audit_entry_in_one_step,
    gives_an_empty_flag_set_for_an_unknown_environment,
    keeps_each_environment_apart,
    changes_the_version_on_each_write,
    refuses_to_delete_a_flag_that_does_not_exist,
    gives_copies,
    stores_segments,
    keeps_every_field_of_a_large_flag,
    gives_a_gapless_valid_chain_under_concurrent_writes,
]
