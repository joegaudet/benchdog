import re
from typing import Any

import pytest

from benchdog_authz import UnsupportedPlanError
from benchdog_authz.engines.opa import compile_rego, condition_from_compile, rego_module

# Terms in the shape of the OPA Compile API (`/v1/compile`).
Term = dict[str, Any]


def v(value: str) -> Term:
    return {"type": "var", "value": value}


def s(value: str) -> Term:
    return {"type": "string", "value": value}


def n(value: float) -> Term:
    return {"type": "number", "value": value}


def ref(*parts: str) -> Term:
    return {"type": "ref", "value": [v(parts[0]), *(s(p) for p in parts[1:])]}


def op(name: str) -> Term:
    head, *rest = name.split(".")
    return {"type": "ref", "value": [v(head), *(s(p) for p in rest)]}


def get(key: str, root: str = "attributes") -> Term:
    obj = (
        ref("input", "resource", "attributes") if root == "attributes" else ref("input", "resource")
    )
    return {"type": "call", "value": [op("object.get"), obj, s(key), {"type": "null", "value": {}}]}


POLICY: Any = {
    "roles": {"viewer": {"permissions": ["invoice.read"]}},
    "rules": [
        {
            "name": "big",
            "effect": "deny",
            "permissions": ["invoice.approve"],
            "when": {"gt": [{"ref": "resource.attributes.amount"}, 10000]},
        }
    ],
}


def test_the_module_declares_the_package_and_the_rego_v1_syntax() -> None:
    module = rego_module(POLICY, "benchdog.authz")
    assert re.search(r"^package benchdog\.authz$", module, re.M)
    assert "import rego.v1" in module


def test_the_module_reads_a_missing_value_as_null() -> None:
    module = rego_module(POLICY, "benchdog.authz")
    assert 'object.get(input.resource.attributes, "amount", null)' in module


def test_the_module_compares_only_numbers() -> None:
    module = rego_module(POLICY, "benchdog.authz")
    assert "bd_gt(a, b) if {" in module
    assert "is_number(a)" in module


def test_the_module_has_the_decision_order() -> None:
    module = rego_module(POLICY, "benchdog.authz")
    assert (
        'decision := {"allow": false, "reason": "DENY", '
        '"policy": concat("", ["rule:", min(bd_deny_hits)])} if {\n\tcount(bd_deny_hits) > 0\n}'
        in module
    )
    assert module.rstrip().endswith('} else := {"allow": false, "reason": "NO_MATCH"}')


def test_each_rule_has_a_rego_rule_for_its_condition() -> None:
    compiled = compile_rego(POLICY, "benchdog.authz")
    assert compiled.when == {"big": "bd_c0"}
    assert "bd_c0 if bd_gt(" in compiled.module
    assert 'bd_when contains "big" if bd_c0' in compiled.module


def test_and_or_and_not_are_rules() -> None:
    policy: Any = {
        "roles": {},
        "rules": [
            {
                "name": "x",
                "effect": "allow",
                "permissions": ["*"],
                "when": {"and": [True, {"or": [False, {"not": True}]}]},
            }
        ],
    }
    module = rego_module(policy, "p")
    assert "bd_c0 if { bd_c1; bd_c2 }" in module
    assert "bd_c2 if bd_c3" in module
    assert "bd_c2 if bd_c4" in module
    assert "bd_c4 if not bd_c5" in module


def test_a_reference_that_spec_11_3_does_not_define_raises() -> None:
    policy: Any = {
        "roles": {},
        "rules": [
            {
                "name": "x",
                "effect": "allow",
                "permissions": ["*"],
                "when": {"eq": [{"ref": "resource.kind"}, "a"]},
            }
        ],
    }
    with pytest.raises(ValueError, match=r"resource\.kind"):
        rego_module(policy, "benchdog.authz")


def test_no_query_is_false_and_an_empty_query_is_true() -> None:
    assert condition_from_compile({"result": {}}) is False
    assert condition_from_compile({"result": {"queries": [[]]}}) is True


def test_object_get_with_a_value_is_an_equality() -> None:
    result = {"result": {"queries": [[{"index": 0, "terms": [*get("ownerId")["value"], s("u1")]}]]}}
    assert condition_from_compile(result) == {"eq": [{"ref": "resource.attributes.ownerId"}, "u1"]}


def test_the_is_number_guard_of_a_comparison_goes_away() -> None:
    result = {
        "result": {
            "queries": [
                [
                    {"index": 0, "terms": [op("is_number"), get("amount")]},
                    {"index": 1, "terms": [op("gt"), get("amount"), n(10000)]},
                ]
            ]
        }
    }
    assert condition_from_compile(result) == {"gt": [{"ref": "resource.attributes.amount"}, 10000]}


def test_an_is_number_guard_with_no_comparison_is_a_number_test() -> None:
    result = {"result": {"queries": [[{"index": 0, "terms": [op("is_number"), get("amount")]}]]}}
    x = {"ref": "resource.attributes.amount"}
    assert condition_from_compile(result) == {"or": [{"lt": [x, 0]}, {"gte": [x, 0]}]}


def test_two_queries_are_or_and_a_negated_support_rule_is_not() -> None:
    result = {
        "result": {
            "queries": [
                [{"index": 0, "terms": [op("eq"), get("tenant", "resource"), s("t1")]}],
                [{"index": 0, "negated": True, "terms": ref("data", "partial", "__not1__")}],
            ],
            "support": [
                {
                    "package": {"path": [v("data"), s("partial")]},
                    "rules": [
                        {
                            "head": {
                                "name": "__not1__",
                                "value": {"type": "boolean", "value": True},
                            },
                            "body": [
                                {"index": 0, "terms": [op("neq"), get("visibility"), s("public")]}
                            ],
                        }
                    ],
                }
            ],
        }
    }
    assert condition_from_compile(result) == {
        "or": [
            {"eq": [{"ref": "resource.tenant"}, "t1"]},
            {"not": {"ne": [{"ref": "resource.attributes.visibility"}, "public"]}},
        ]
    }


def test_a_variable_that_object_get_binds_is_followed() -> None:
    result = {
        "result": {
            "queries": [
                [
                    {"index": 0, "terms": [*get("team")["value"], v("__local0__")]},
                    {
                        "index": 1,
                        "terms": [
                            op("internal.member_2"),
                            v("__local0__"),
                            {"type": "array", "value": [s("a"), s("b")]},
                        ],
                    },
                ]
            ]
        }
    }
    assert condition_from_compile(result) == {
        "in": [{"ref": "resource.attributes.team"}, ["a", "b"]]
    }


def test_a_built_in_that_the_plan_grammar_does_not_have_raises() -> None:
    result = {
        "result": {"queries": [[{"index": 0, "terms": [op("startswith"), get("name"), s("a")]}]]}
    }
    with pytest.raises(UnsupportedPlanError):
        condition_from_compile(result)


def test_a_reference_out_of_the_resource_raises() -> None:
    result = {
        "result": {
            "queries": [
                [{"index": 0, "terms": [op("eq"), ref("input", "resource", "kind"), s("a")]}]
            ]
        }
    }
    with pytest.raises(UnsupportedPlanError, match=r"input\.resource\.kind"):
        condition_from_compile(result)
