from typing import Any

import pytest

from benchdog_authz.engines.openfga import (
    object_id,
    open_fga_model,
    pattern_chain,
    reads_resource,
    ref_cel,
)

POLICY: Any = {
    "roles": {"viewer": {"permissions": ["invoice.read"]}},
    "rules": [
        {
            "name": "freeze",
            "effect": "deny",
            "permissions": ["invoice.*"],
            "when": {"eq": [{"ref": "context.freeze"}, True]},
        },
        {
            "name": "own",
            "effect": "allow",
            "permissions": ["invoice.read"],
            "when": {"eq": [{"ref": "resource.attributes.ownerId"}, {"ref": "principal.id"}]},
        },
    ],
}


def test_object_id_escapes_the_characters_that_openfga_ids_cannot_hold() -> None:
    assert object_id("invoice.*") == "invoice.%2A"
    assert object_id("*") == "%2A"
    assert object_id("a:b#c d%") == "a%3Ab%23c%20d%25"


def test_pattern_chain_links_a_permission_to_each_pattern_that_matches_it() -> None:
    assert pattern_chain("invoice.read") == [
        {
            "user": "permission:invoice.%2A",
            "relation": "parent",
            "object": "permission:invoice.read",
        },
        {"user": "permission:%2A", "relation": "parent", "object": "permission:invoice.%2A"},
    ]
    assert [t["object"] for t in pattern_chain("a.b.c")] == [
        "permission:a.b.c",
        "permission:a.b.%2A",
        "permission:a.%2A",
    ]


def test_ref_cel_reads_a_missing_value_as_null_with_any_key() -> None:
    assert ref_cel("resource.attributes.a-b") == (
        'dyn("a-b" in resource.attributes ? resource.attributes["a-b"] : null)'
    )
    assert ref_cel("context.hour") == 'dyn("hour" in context ? context["hour"] : null)'
    assert ref_cel("principal.tenant") == (
        'dyn("tenant" in principal ? principal["tenant"] : null)'
    )


def test_ref_cel_rejects_a_reference_that_spec_11_3_does_not_define() -> None:
    with pytest.raises(ValueError, match=r"resource\.kind"):
        ref_cel("resource.kind")


def test_reads_resource_is_true_when_a_condition_reads_the_resource() -> None:
    assert reads_resource({"not": {"eq": [{"ref": "resource.id"}, "x"]}}) is True
    assert reads_resource({"eq": [{"ref": "context.freeze"}, True]}) is False
    assert reads_resource(True) is False


def test_the_model_has_a_cel_condition_for_each_rule() -> None:
    model = open_fga_model(POLICY).model
    assert model["schema_version"] == "1.1"
    assert list(model["conditions"]) == ["bd_rule_0", "bd_rule_1"]
    condition = model["conditions"]["bd_rule_0"]
    assert condition["expression"] == (
        '(dyn("freeze" in context ? context["freeze"] : null) == true)'
    )
    assert set(condition["parameters"]) == {"principal", "resource", "context"}


def test_the_model_has_the_four_types() -> None:
    model = open_fga_model(POLICY).model
    assert [t["type"] for t in model["type_definitions"]] == ["user", "role", "rule", "permission"]
    permission = model["type_definitions"][3]
    assert set(permission["relations"]) == {
        "parent",
        "granted",
        "denied",
        "granted_r",
        "denied_r",
        "granted_r_any",
        "denied_r_any",
        "check_granted",
        "check_denied",
    }
    rule = model["type_definitions"][2]
    active = rule["metadata"]["relations"]["active"]["directly_related_user_types"]
    assert active == [
        {"type": "user", "wildcard": {}},
        {"type": "user", "wildcard": {}, "condition": "bd_rule_0"},
        {"type": "user", "wildcard": {}, "condition": "bd_rule_1"},
    ]


def test_the_roles_and_the_rules_are_tuples() -> None:
    tuples = open_fga_model(POLICY).tuples
    assert {
        "user": "role:viewer#assignee",
        "relation": "granted",
        "object": "permission:invoice.read",
    } in tuples
    assert {
        "user": "user:*",
        "relation": "active",
        "object": "rule:0",
        "condition": {"name": "bd_rule_0"},
    } in tuples
    assert {
        "user": "rule:0#active",
        "relation": "denied",
        "object": "permission:invoice.%2A",
    } in tuples


def test_a_rule_that_reads_the_resource_is_on_the_relations_for_the_plan() -> None:
    tuples = open_fga_model(POLICY).tuples
    assert {
        "user": "rule:1#active",
        "relation": "granted_r",
        "object": "permission:invoice.read",
    } in tuples
    assert {
        "user": "rule:1#linked",
        "relation": "granted_r_any",
        "object": "permission:invoice.read",
    } in tuples
