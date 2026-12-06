from typing import Any

import pytest

from benchdog_authz import Scope, combine, eval_condition, json_equal, negate, partial


@pytest.mark.parametrize(
    ("a", "b", "equal"),
    [
        (1, 1.0, True),
        (0, -0.0, True),
        (True, 1, False),
        (1, True, False),
        (False, 0, False),
        (0.0, False, False),
        (True, True, True),
        (None, None, True),
        (None, False, False),
        (None, 0, False),
        ("1", 1, False),
        ([1, 2], [1.0, 2.0], True),
        ([1, 2], [2, 1], False),
        ([True], [1], False),
        ({"a": 1, "b": [True]}, {"b": [True], "a": 1.0}, True),
        ({"a": 1}, {"a": True}, False),
        ({"a": 1}, {"a": 1, "b": 2}, False),
        ({"a": 1}, [1], False),
    ],
)
def test_json_equal(a: Any, b: Any, equal: bool) -> None:
    assert json_equal(a, b) is equal
    assert json_equal(b, a) is equal


def test_eq_in_and_ne_use_json_equality_and_not_python_equality() -> None:
    scope = {"context": {"flag": True, "n": 1}}
    assert eval_condition({"eq": [{"ref": "context.flag"}, 1]}, scope) is False
    assert eval_condition({"ne": [{"ref": "context.n"}, True]}, scope) is True
    assert eval_condition({"in": [{"ref": "context.n"}, [True, "1"]]}, scope) is False
    assert eval_condition({"in": [{"ref": "context.n"}, [True, 1.0]]}, scope) is True


def test_a_comparison_needs_two_numbers_and_a_bool_is_not_a_number() -> None:
    scope = {"context": {"t": True, "n": 2}}
    assert eval_condition({"gt": [{"ref": "context.t"}, 0]}, scope) is False
    assert eval_condition({"lte": [{"ref": "context.n"}, 2.0]}, scope) is True
    assert eval_condition({"lt": ["1", 2]}, scope) is False
    assert eval_condition({"gte": [{"ref": "context.missing"}, 0]}, scope) is False


def test_a_reference_to_a_missing_value_is_null() -> None:
    scope: Scope = {"principal": {"attributes": {}}, "context": {}}
    assert eval_condition({"eq": [{"ref": "principal.attributes.x"}, None]}, scope) is True
    assert eval_condition({"eq": [{"ref": "context.a.b"}, None]}, scope) is True
    # A root that the scope does not have is also null.
    assert eval_condition({"eq": [{"ref": "resource.id"}, None]}, scope) is True


def test_partial_keeps_the_references_to_an_unknown_root() -> None:
    known = {"principal": {"id": "u1"}, "context": {"freeze": False}}
    c = {
        "and": [
            {"eq": [{"ref": "resource.attributes.ownerId"}, {"ref": "principal.id"}]},
            {"not": {"eq": [{"ref": "context.freeze"}, True]}},
        ]
    }
    assert partial(c, known) == {"eq": [{"ref": "resource.attributes.ownerId"}, "u1"]}
    assert partial({"or": [c, {"eq": [{"ref": "context.freeze"}, False]}]}, known) is True


def test_combine_and_negate_fold_constants() -> None:
    x = {"eq": [{"ref": "resource.id"}, "a"]}
    assert combine("and", []) is True
    assert combine("or", []) is False
    assert combine("and", [True, x]) == x
    assert combine("and", [x, False]) is False
    assert combine("or", [x, True]) is True
    assert combine("or", [x, x]) == {"or": [x, x]}
    assert negate(True) is False
    assert negate({"not": x}) == x
    assert negate(x) == {"not": x}
