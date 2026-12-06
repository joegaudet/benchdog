from typing import Any

import pytest
from benchdog_authz import Principal, create_authz, memory_engine
from benchdog_authz.host_contract import AUTHZ_HOST_POLICY
from contract_app import make_app
from flask import Flask, jsonify
from flask.typing import ResponseReturnValue

from benchdog_flask import FlaskAuthz, authz_required, decision_of, scope

client = make_app().test_client()


def call(method: str, path: str, user: str | None = None) -> tuple[int, Any]:
    headers = {"Authorization": f"Bearer {user}"} if user else {}
    response = client.open(path, method=method, headers=headers)
    return response.status_code, response.get_json()


def test_401_with_no_principal() -> None:
    assert call("GET", "/me") == (401, {"error": "unauthenticated"})
    assert call("GET", "/invoices/i1")[0] == 401
    assert call("GET", "/invoices/i1", "nobody")[0] == 401
    assert call("GET", "/invoices")[0] == 401


def test_the_principal_on_the_request() -> None:
    assert call("GET", "/me", "val") == (200, {"id": "val"})


def test_a_role_and_a_rule_allow() -> None:
    assert call("GET", "/invoices/i3", "val") == (200, {"id": "i3", "by": "val"})
    assert call("GET", "/invoices/i2", "olga") == (200, {"id": "i2", "by": "olga"})


def test_403_with_the_reason_and_the_rule() -> None:
    assert call("GET", "/invoices/i3", "olga") == (
        403,
        {"error": "forbidden", "reason": "NO_MATCH"},
    )
    assert call("POST", "/invoices/i1/approve", "amy") == (
        403,
        {"error": "forbidden", "reason": "DENY", "policy": "rule:mfa-for-approve"},
    )
    assert call("POST", "/invoices/i1/approve", "mia") == (200, {"id": "i1", "by": "mia"})


def test_a_failed_check_denies() -> None:
    assert call("GET", "/invoices/i1", "broken") == (
        403,
        {"error": "forbidden", "reason": "ERROR"},
    )


def test_scope() -> None:
    assert call("GET", "/invoices", "val") == (200, {"ids": ["i1", "i2", "i3"]})
    assert call("GET", "/invoices", "olga") == (200, {"ids": ["i2"]})


VAL: Principal = {"id": "val", "kind": "user", "roles": ["viewer"], "attributes": {}}


def test_init_app_the_context_and_the_decision() -> None:
    app = Flask(__name__)
    contexts: list[str] = []

    def context() -> dict[str, Any]:
        contexts.append("called")
        return {}

    ext = FlaskAuthz(principal=lambda: VAL, context=context)
    ext.init_app(app, create_authz(memory_engine(AUTHZ_HOST_POLICY)))

    @app.get("/invoices/<id>")
    @authz_required("read", lambda id: {"kind": "invoice", "id": id, "attributes": {}})
    def show(id: str) -> ResponseReturnValue:
        return jsonify({"decision": decision_of(), "plan": scope("read", "invoice")})

    body = app.test_client().get("/invoices/i1").get_json()
    assert body["decision"] == {"allow": True, "reason": "ALLOW", "policy": "role:viewer"}
    assert body["plan"] != "never"
    assert contexts == ["called", "called"]


def test_scope_with_no_principal_is_never() -> None:
    app = Flask(__name__)
    FlaskAuthz(app, create_authz(memory_engine(AUTHZ_HOST_POLICY)), principal=lambda: None)
    with app.test_request_context("/"):
        assert scope("read", "invoice") == "never"
        assert decision_of() is None


def test_the_extension_needs_an_authz() -> None:
    with pytest.raises(ValueError, match="Authz"):
        FlaskAuthz(Flask(__name__), principal=lambda: None)
    with Flask(__name__).test_request_context("/"), pytest.raises(RuntimeError, match="FlaskAuthz"):
        scope("read", "invoice")
