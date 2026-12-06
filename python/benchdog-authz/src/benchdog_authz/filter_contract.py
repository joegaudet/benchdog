"""The filter cases (``filterCases`` in ``packages/authz-tests``) for an ORM adapter.

The cases test the null rules of SPEC 11.3: a missing value is null, and ``not``, ``ne`` and
``in`` with null. Each row has the columns ``id``, ``tenant`` and the attributes ``ownerId``,
``amount`` (a number), ``team``, ``archived`` (a bool) and ``visibility``. Run each case
against your database. Also run the cases of ``spec/vectors/authz/plan.json``.
"""

from dataclasses import dataclass

from .decide import evaluate_plan
from .types import QueryPlan, Resource


@dataclass(frozen=True)
class FilterCase:
    """A plan to run against stored rows, with the ids that it must match (A7)."""

    name: str
    plan: QueryPlan
    resources: list[Resource]
    matches: list[str]


FILTER_ROWS: list[Resource] = [
    {
        "kind": "item",
        "id": "a",
        "tenant": "t1",
        "attributes": {
            "ownerId": "u1",
            "amount": 5,
            "team": "blue",
            "archived": False,
            "visibility": "public",
        },
    },
    {
        "kind": "item",
        "id": "b",
        "tenant": "t2",
        "attributes": {"ownerId": "u2", "amount": 50, "team": "red", "archived": True},
    },
    {"kind": "item", "id": "c", "attributes": {"amount": 500}},
    {"kind": "item", "id": "d", "tenant": "t1", "attributes": {}},
]

FILTER_COLUMNS: dict[str, str] = {
    "resource.id": "id",
    "resource.tenant": "tenant",
    "resource.attributes.ownerId": "ownerId",
    "resource.attributes.amount": "amount",
    "resource.attributes.team": "team",
    "resource.attributes.archived": "archived",
    "resource.attributes.visibility": "visibility",
}
"""The column of each reference in the filter cases."""


def _ref(path: str) -> dict[str, str]:
    return {"ref": path}


_NULL_PLANS: list[tuple[str, QueryPlan]] = [
    (
        "not equal to a value: null rows match",
        {"condition": {"ne": [_ref("resource.attributes.ownerId"), "u1"]}},
    ),
    (
        "not (equal to a value): null rows match",
        {"condition": {"not": {"eq": [_ref("resource.attributes.ownerId"), "u1"]}}},
    ),
    ("equal to null", {"condition": {"eq": [_ref("resource.tenant"), None]}}),
    ("not equal to null", {"condition": {"ne": [None, _ref("resource.tenant")]}}),
    (
        "in a list with null",
        {"condition": {"in": [_ref("resource.attributes.team"), ["red", None]]}},
    ),
    (
        "not in a list with null",
        {"condition": {"not": {"in": [_ref("resource.attributes.team"), ["red", None]]}}},
    ),
    (
        "not in a list",
        {"condition": {"not": {"in": [_ref("resource.attributes.team"), ["red"]]}}},
    ),
    ("in an empty list", {"condition": {"in": [_ref("resource.attributes.team"), []]}}),
    ("a number on the left", {"condition": {"lt": [10, _ref("resource.attributes.amount")]}}),
    (
        "not greater than: null rows match",
        {"condition": {"not": {"gt": [_ref("resource.attributes.amount"), 10]}}},
    ),
    ("a boolean", {"condition": {"eq": [_ref("resource.attributes.archived"), False]}}),
    (
        "and, or",
        {
            "condition": {
                "or": [
                    {
                        "and": [
                            {"eq": [_ref("resource.tenant"), "t1"]},
                            {"gte": [_ref("resource.attributes.amount"), 5]},
                        ]
                    },
                    {"eq": [_ref("resource.id"), "c"]},
                ]
            }
        },
    ),
    ("always", "always"),
    ("never", "never"),
]


def null_filter_cases() -> list[FilterCase]:
    """The cases for the null rules. The expected ids come from ``evaluate_plan``."""
    return [
        FilterCase(
            name,
            plan,
            FILTER_ROWS,
            [r["id"] for r in FILTER_ROWS if "id" in r and evaluate_plan(plan, r)],
        )
        for name, plan in _NULL_PLANS
    ]
