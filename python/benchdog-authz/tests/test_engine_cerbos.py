from typing import Any

import pytest

from benchdog_authz import UnsupportedPlanError
from benchdog_authz.cel import cel_condition
from benchdog_authz.engines.cerbos import (
    action_of,
    cerbos_policies,
    condition_cel,
    condition_from_plan,
    plan_node,
)

POLICY: Any = {
    "roles": {"viewer": {"permissions": ["invoice.read"]}, "admin": {"permissions": ["*"]}},
    "rules": [
        {
            "name": "big",
            "effect": "deny",
            "permissions": ["invoice.*"],
            "when": {"gt": [{"ref": "resource.attributes.amount"}, 10000]},
        },
        {
            "name": "own",
            "effect": "allow",
            "permissions": ["invoice.read"],
            "when": {"eq": [{"ref": "resource.attributes.ownerId"}, {"ref": "principal.id"}]},
        },
    ],
}

# Plan nodes in the shape of the Cerbos clients.
Node = dict[str, Any]


def op(operator: str, *operands: Node) -> Node:
    return {"operator": operator, "operands": list(operands)}


def name(n: str) -> Node:
    return {"name": n}


def val(value: Any) -> Node:
    return {"value": value}


def attr(k: str) -> Node:
    x = name(f"request.resource.attr.{k}")
    return op("if", op("has", x), x, val(None))


def is_type(x: Node, t: str) -> Node:
    return op("eq", op("type", x), name(t))


def test_action_of_writes_a_permission_pattern_as_a_cerbos_action() -> None:
    assert action_of("invoice.read") == "invoice:read"
    assert action_of("invoice.*") == "invoice:*"
    assert action_of("*") == "*"


def test_the_decision_policy_is_one_resource_policy_for_all_kinds() -> None:
    doc, _ = cerbos_policies(POLICY, resource_kind="benchdog")
    assert doc["apiVersion"] == "api.cerbos.dev/v1"
    assert doc["resourcePolicy"]["resource"] == "benchdog"
    assert doc["resourcePolicy"]["version"] == "default"


def test_the_decision_policy_has_a_rule_for_each_role_the_permissions_and_each_rule() -> None:
    doc, _ = cerbos_policies(POLICY)
    rules = doc["resourcePolicy"]["rules"]
    assert [[r["effect"], r["roles"], r["actions"]] for r in rules] == [
        ["EFFECT_ALLOW", ["admin"], ["*"]],
        ["EFFECT_ALLOW", ["viewer"], ["invoice:read"]],
        ["EFFECT_ALLOW", ["*"], ["*"]],
        ["EFFECT_DENY", ["*"], ["invoice:*"]],
        ["EFFECT_ALLOW", ["*"], ["invoice:read"]],
    ]


def test_the_explain_policy_has_one_rule_with_an_output() -> None:
    _, explain = cerbos_policies(POLICY)
    assert explain["resourcePolicy"]["resource"] == "benchdog_explain"
    rules = explain["resourcePolicy"]["rules"]
    assert len(rules) == 1
    output = rules[0]["output"]["when"]["ruleActivated"]
    assert '"deny": [' in output
    assert '? "big" : ""' in output


def test_a_role_name_that_the_adapter_uses_raises() -> None:
    with pytest.raises(ValueError, match="benchdog:principal"):
        cerbos_policies({"roles": {"benchdog:principal": {"permissions": []}}, "rules": []})


def test_condition_cel_reads_a_missing_value_as_null() -> None:
    assert (
        condition_cel({"eq": [{"ref": "resource.attributes.label"}, None]})
        == "((has(R.attr.label) ? R.attr.label : null) == null)"
    )


def test_condition_cel_compares_only_numbers() -> None:
    assert (
        "type((has(P.attr.bd_context.hour) ? P.attr.bd_context.hour : null)) == double"
        in condition_cel({"lt": [{"ref": "context.hour"}, 17]})
    )


def test_condition_cel_computes_a_condition_of_two_literals_now() -> None:
    assert condition_cel({"eq": ["10", 10]}) == "false"
    assert condition_cel({"lt": ["a", 1]}) == "false"
    assert condition_cel({"in": [{"ref": "principal.id"}, "a"]}) == "false"


def test_condition_cel_reads_the_ids_and_the_tenants() -> None:
    assert condition_cel({"eq": [{"ref": "principal.id"}, {"ref": "resource.id"}]}) == (
        "(P.id == (R.attr.bd_has_id == true ? R.id : null))"
    )
    assert condition_cel({"ne": [{"ref": "resource.tenant"}, "t1"]}) == (
        '((has(R.attr.bd_tenant) ? R.attr.bd_tenant : null) != "t1")'
    )


def test_condition_cel_writes_and_or_not_and_in() -> None:
    c: Any = {
        "and": [
            {"or": [True, {"not": {"in": [{"ref": "principal.id"}, ["a", "b"]]}}]},
            {"in": ["a", {"ref": "resource.attributes.tags"}]},
        ]
    }
    tags = "(has(R.attr.tags) ? R.attr.tags : null)"
    assert condition_cel(c) == (
        f'((true || !(P.id in ["a", "b"])) && (type({tags}) == list && "a" in {tags}))'
    )


def test_condition_cel_rejects_an_attribute_name_that_is_not_a_cel_identifier() -> None:
    with pytest.raises(ValueError, match="a-b"):
        condition_cel({"eq": [{"ref": "resource.attributes.a-b"}, 1]})


def test_cel_condition_rejects_an_unknown_operator() -> None:
    with pytest.raises(ValueError, match="like"):
        cel_condition({"like": [{"ref": "principal.id"}, "a"]}, lambda path: path)


def test_the_missing_is_null_pattern_is_a_reference() -> None:
    assert condition_from_plan(op("eq", attr("ownerId"), val("u1"))) == {
        "eq": [{"ref": "resource.attributes.ownerId"}, "u1"]
    }


def test_a_number_guard_next_to_a_comparison_goes_away() -> None:
    x = attr("amount")
    guarded = op(
        "and",
        op("or", op("or", is_type(x, "int"), is_type(x, "uint")), is_type(x, "double")),
        op("gt", x, val(10000)),
    )
    assert condition_from_plan(op("not", guarded)) == {
        "not": {"gt": [{"ref": "resource.attributes.amount"}, 10000]}
    }


def test_the_plan_reads_the_tenant_and_the_id() -> None:
    resource_id = op(
        "if",
        op("eq", name("request.resource.attr.bd_has_id"), val(True)),
        name("request.resource.id"),
        val(None),
    )
    plan = op("and", op("eq", attr("bd_tenant"), val("t1")), op("ne", resource_id, val("x")))
    assert condition_from_plan(plan) == {
        "and": [
            {"eq": [{"ref": "resource.tenant"}, "t1"]},
            {"ne": [{"ref": "resource.id"}, "x"]},
        ]
    }


def test_the_plan_reads_in_with_a_list_guard() -> None:
    tags = attr("tags")
    plan = op("and", is_type(tags, "list"), op("in", val("u1"), tags))
    assert condition_from_plan(plan) == {"in": ["u1", {"ref": "resource.attributes.tags"}]}


def test_the_plan_reads_le_and_ge() -> None:
    plan = op("or", op("le", attr("a"), val(1)), op("ge", attr("b"), val(2)))
    assert condition_from_plan(plan) == {
        "or": [
            {"lte": [{"ref": "resource.attributes.a"}, 1]},
            {"gte": [{"ref": "resource.attributes.b"}, 2]},
        ]
    }


def test_an_operator_that_the_plan_grammar_does_not_have_raises() -> None:
    with pytest.raises(UnsupportedPlanError):
        condition_from_plan(op("startsWith", attr("name"), val("a")))


def test_a_list_guard_with_no_in_raises() -> None:
    with pytest.raises(UnsupportedPlanError):
        condition_from_plan(is_type(attr("tags"), "list"))


def test_plan_node_reads_the_http_shape() -> None:
    http = {
        "expression": {
            "operator": "eq",
            "operands": [{"variable": "request.resource.attr.a"}, {"value": None}],
        }
    }
    assert plan_node(http) == op("eq", name("request.resource.attr.a"), val(None))
