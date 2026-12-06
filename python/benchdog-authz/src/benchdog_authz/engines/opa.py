"""The OPA engine adapter (extra ``opa``). It uses the OPA HTTP API.

The default model (SPEC 11.5) is a Rego package, made from the policy. A check reads
``decision``. A plan reads ``rows``, and gets the condition of each rule from OPA partial
evaluation (``/v1/compile``) with ``input.resource`` unknown (SPEC 11.7).
"""

import json
import re
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Final, TypeAlias

from ..condition import combine, is_ref, negate, op_of
from ..decide import DecisionRow, plan_from_rows
from ..types import (
    Check,
    Condition,
    Context,
    Decision,
    Operand,
    Policy,
    Principal,
    QueryPlan,
    Resource,
    UnsupportedPlanError,
)
from ._http import JsonHttp

__all__ = [
    "OpaEngine",
    "RegoModule",
    "compile_rego",
    "condition_from_compile",
    "opa_engine",
    "rego_module",
]


def _lit(x: Any) -> str:
    """A JSON value as Rego text."""
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def _ref_rego(path: str) -> str:
    """A reference of SPEC 11.3 as Rego. A missing value is null, as SPEC 11.3 says."""
    root, *rest = path.split(".")
    key = _lit(rest[-1] if rest else "")
    if root == "context" and len(rest) == 1:
        return f"object.get(input.context, {key}, null)"
    if root in ("principal", "resource"):
        if len(rest) == 2 and rest[0] == "attributes":
            return f"object.get(input.{root}.attributes, {key}, null)"
        if len(rest) == 1 and rest[0] in ("id", "tenant"):
            return f"object.get(input.{root}, {key}, null)"
    raise ValueError(f'Authz: "{path}" is not a reference of SPEC 11.3.')


def _operand(x: Operand) -> str:
    return _ref_rego(x["ref"]) if is_ref(x) else _lit(x)


_COMPARE: Final = {"in": "bd_in", "lt": "bd_lt", "lte": "bd_lte", "gt": "bd_gt", "gte": "bd_gte"}


class _Conditions:
    """Writes each node of a condition as a Rego rule."""

    def __init__(self) -> None:
        self.lines: list[str] = []
        self._next = 0

    def add(self, c: Condition) -> str:
        """Writes the rules of a condition. Returns the name of the root rule."""
        name = f"bd_c{self._next}"
        self._next += 1

        def rule(body: str) -> None:
            self.lines.append(f"{name} if {body}")

        if isinstance(c, bool):
            rule("true" if c else "false")
            return name
        op = op_of(c)
        if op == "and":
            rule("{ " + "; ".join(self.add(x) for x in c["and"]) + " }")
        elif op == "or":
            for x in c["or"]:
                rule(self.add(x))
        elif op == "not":
            rule(f"not {self.add(c['not'])}")
        else:
            a, b = (_operand(x) for x in c[op])
            if op == "eq":
                rule(f"{a} == {b}")
            elif op == "ne":
                rule(f"{a} != {b}")
            elif op in _COMPARE:
                rule(f"{_COMPARE[op]}({a}, {b})")
            else:
                raise ValueError(f'Authz: "{op}" is not a condition of SPEC 11.3.')
        return name


@dataclass(frozen=True)
class RegoModule:
    """A generated Rego module, and the name of the Rego rule of the ``when`` of each rule."""

    module: str
    when: dict[str, str] = field(default_factory=dict)


_COMPARE_HELPERS: Final = "\n\n".join(
    f"bd_{name}(a, b) if {{\n\tis_number(a)\n\tis_number(b)\n\ta {sign} b\n}}"
    for name, sign in (("lt", "<"), ("lte", "<="), ("gt", ">"), ("gte", ">="))
)


def _branch(allow: bool, reason: str, prefix: str, names: str) -> str:
    """One branch of the ``decision`` rule. It decides when the set ``names`` is not empty."""
    decision = (
        f'{{"allow": {"true" if allow else "false"}, "reason": "{reason}", '
        f'"policy": concat("", ["{prefix}:", min({names})])}}'
    )
    return f"{decision} if {{\n\tcount({names}) > 0\n}}"


def compile_rego(policy: Policy, package_name: str) -> RegoModule:
    """The default model (SPEC 11.5) as a Rego package, with the names of the rule conditions.

    The input is ``principal``, ``action``, ``kind``, ``context`` and (for a check)
    ``resource``. ``decision`` is the decision. ``rows`` are the rows that can match, in
    decision order, for a plan.
    """
    conditions = _Conditions()
    when: dict[str, str] = {}
    rule_lines: list[str] = []
    for rule in policy["rules"]:
        c = conditions.add(rule["when"])
        when[rule["name"]] = c
        names = "bd_deny_names" if rule["effect"] == "deny" else "bd_allow_names"
        rule_lines.append(
            f"{names} contains {_lit(rule['name'])} if "
            f"{{ some p in {_lit(rule['permissions'])}; bd_matches(p, bd_permission) }}"
        )
        rule_lines.append(f"bd_when contains {_lit(rule['name'])} if {c}")
    roles = {name: role["permissions"] for name, role in policy["roles"].items()}
    rule_text = "\n\n".join(rule_lines)
    decision_text = "decision := " + " else := ".join(
        [
            _branch(False, "DENY", "rule", "bd_deny_hits"),
            _branch(True, "ALLOW", "role", "bd_role_names"),
            _branch(True, "ALLOW", "permission", "bd_permission_names"),
            _branch(True, "ALLOW", "rule", "bd_allow_hits"),
            '{"allow": false, "reason": "NO_MATCH"}',
        ]
    )
    condition_text = "\n\n".join(conditions.lines)
    module = f"""package {package_name}

import rego.v1

# Generated by benchdog-authz from a Benchdog policy (SPEC 11). Do not edit.

bd_roles := {_lit(roles)}

bd_permission := concat(".", [input.kind, input.action])

bd_matches(p, _) if p == "*"

bd_matches(p, perm) if p == perm

bd_matches(p, perm) if {{
\tendswith(p, ".*")
\tstartswith(perm, trim_suffix(p, "*"))
}}

bd_in(a, b) if {{
\tis_array(b)
\ta in b
}}

{_COMPARE_HELPERS}

bd_deny_names contains n if {{
\tsome n in []
}}

bd_allow_names contains n if {{
\tsome n in []
}}

bd_when contains n if {{
\tsome n in []
}}

{rule_text}

{condition_text}

bd_role_names contains r if {{
\tsome r in input.principal.roles
\tsome p in object.get(bd_roles, r, [])
\tbd_matches(p, bd_permission)
}}

bd_permission_names contains p if {{
\tsome p in object.get(input.principal, "permissions", [])
\tbd_matches(p, bd_permission)
}}

bd_deny_hits := {{n | some n in bd_deny_names; n in bd_when}}

bd_allow_hits := {{n | some n in bd_allow_names; n in bd_when}}

rows := array.concat(
\tarray.concat(
\t\t[{{"step": "deny", "name": n}} | some n in sort(bd_deny_names)],
\t\t[{{"step": "role", "name": n}} | some n in sort(bd_role_names)],
\t),
\tarray.concat(
\t\t[{{"step": "permission", "name": n}} | some n in sort(bd_permission_names)],
\t\t[{{"step": "allow", "name": n}} | some n in sort(bd_allow_names)],
\t),
)

{decision_text}
"""
    return RegoModule(module, when)


def rego_module(policy: Policy, package_name: str) -> str:
    """The Rego module of the default model. A host can put it in its own OPA bundle."""
    return compile_rego(policy, package_name).module


# The Compile API (POST /v1/compile) and its AST.

Term: TypeAlias = dict[str, Any]
"""A term of the OPA AST: ``{"type": ..., "value": ...}``."""

Expr: TypeAlias = dict[str, Any]
"""An expression of the OPA AST: ``{"index": ..., "negated": ..., "terms": ...}``."""


@dataclass(frozen=True)
class _Var:
    """A variable of a query that no expression binds to a value."""

    name: str


_Value: TypeAlias = Operand | _Var


class _NoScalar:
    """The term is not a scalar."""


_NO_SCALAR: Final = _NoScalar()

_RESOURCE_PATH: Final = re.compile(r"^(id|tenant|attributes\.[^.]+)$")


def _unsupported(what: str) -> UnsupportedPlanError:
    return UnsupportedPlanError(f"OPA: the plan has {what}, which a query plan cannot hold.")


def _ref_parts(t: Term) -> list[str] | None:
    if t["type"] != "ref":
        return None
    return [str(p["value"]) for p in t["value"]]


def _op_name(t: Term) -> str:
    parts = _ref_parts(t)
    return ".".join(parts) if parts is not None else ""


def _resource_ref(parts: list[str]) -> Operand:
    """``input.resource...`` as a reference of SPEC 11.3."""
    path = ".".join(parts[2:])
    if parts[:2] == ["input", "resource"] and _RESOURCE_PATH.match(path):
        return {"ref": f"resource.{path}"}
    raise _unsupported(f"the reference {'.'.join(parts)}")


def _scalar(t: Term) -> Any:
    if t["type"] == "null":
        return None
    if t["type"] in ("string", "number", "boolean"):
        return t["value"]
    return _NO_SCALAR


def _key(x: _Value) -> str:
    if isinstance(x, _Var):
        return f"var:{x.name}"
    return json.dumps(x, sort_keys=True)


def _dumps(t: Any) -> str:
    return json.dumps(t, sort_keys=True)


@dataclass(frozen=True)
class _Guard:
    op: str
    x: _Value


class _Translator:
    """Translates the result of a partial evaluation to a condition."""

    def __init__(self, compiled: dict[str, Any]) -> None:
        self.result: dict[str, Any] = compiled.get("result") or {}
        self.support: dict[str, list[dict[str, Any]]] = {}
        for mod in self.result.get("support") or []:
            pkg = ".".join(str(p["value"]) for p in mod["package"]["path"])
            for rule in mod["rules"]:
                self.support.setdefault(f"{pkg}.{rule['head']['name']}", []).append(rule)

    def bodies(self, bodies: list[list[Expr]]) -> Condition:
        return combine("or", [self.body(b) for b in bodies])

    def body(self, exprs: list[Expr]) -> Condition:
        bound: dict[str, _Value] = {}
        binders: list[Expr] = []

        def value(t: Term) -> _Value:
            s = _scalar(t)
            if s is not _NO_SCALAR:
                return s
            if t["type"] == "var":
                return bound.get(str(t["value"]), _Var(str(t["value"])))
            if t["type"] == "array":
                items = [_scalar(x) for x in t["value"]]
                if all(x is not _NO_SCALAR for x in items):
                    return items
                raise _unsupported("a list that is not of literals")
            if t["type"] == "ref":
                parts = _ref_parts(t)
                if parts is not None:
                    return _resource_ref(parts)
            if t["type"] == "call":
                f, obj, key, default = t["value"]
                parts = _ref_parts(obj)
                if (
                    _op_name(f) == "object.get"
                    and parts is not None
                    and _scalar(default) is None
                    and key["type"] == "string"
                ):
                    return _resource_ref([*parts, str(key["value"])])
            raise _unsupported(f"the term {_dumps(t)}")

        # First, the variables that an expression binds (`x = term`, or a call with an output).
        for e in exprs:
            terms = e["terms"]
            if not isinstance(terms, list) or e.get("negated"):
                continue
            f, *args = terms
            name = _op_name(f)
            out: tuple[Term, Term] | None = None
            if name == "object.get" and len(args) == 4:
                out = (args[3], {"type": "call", "value": [f, *args[:3]]})
            elif name in ("eq", "equal", "assign") and len(args) == 2:
                out = (args[0], args[1])
            if out is None:
                continue
            for x, y in (out, (out[1], out[0])):
                if x["type"] == "var" and y["type"] != "var" and str(x["value"]) not in bound:
                    bound[str(x["value"])] = value(y)
                    binders.append(e)

        guards: list[_Guard] = []
        parts: list[Condition] = []
        for e in exprs:
            if any(e is b for b in binders):
                continue
            c = self.expr(e, value, guards)
            if c is not None:
                parts.append(negate(c) if e.get("negated") else c)
        # A type guard is not needed when a comparison on the same value is in the body: the
        # comparisons of SPEC 11.3 are false for other types.
        for g in guards:
            key = _key(g.x)
            if any(_implies(p, g.op, key) for p in parts):
                continue
            if g.op == "is_number" and not isinstance(g.x, _Var):
                parts.append({"or": [{"lt": [g.x, 0]}, {"gte": [g.x, 0]}]})
                continue
            raise _unsupported(f"a type test ({g.op})")
        return combine("and", parts)

    def expr(
        self,
        e: Expr,
        value: Callable[[Term], _Value],
        guards: list[_Guard],
    ) -> Condition | None:
        terms = e["terms"]
        if not isinstance(terms, list):
            if terms["type"] == "boolean":
                return bool(terms["value"])
            parts = _ref_parts(terms)
            rules = self.support.get(".".join(parts) if parts is not None else "")
            if rules is None:
                raise _unsupported(f"the term {_dumps(terms)}")
            return self.bodies([r["body"] for r in rules])
        f, *args = terms
        name = _op_name(f)

        def operands() -> list[Operand]:
            values = [value(x) for x in args[:2]]
            if any(isinstance(v, _Var) for v in values):
                raise _unsupported("a free variable")
            return values

        if name == "object.get":
            out = value(args[3])
            if isinstance(out, _Var):
                return None
            return {"eq": [value({"type": "call", "value": [f, *args[:3]]}), out]}
        if name in ("eq", "equal", "assign"):
            a, b = (value(x) for x in args)
            if isinstance(a, _Var) or isinstance(b, _Var):
                return None
            return {"eq": [a, b]}
        if name == "neq":
            return {"ne": operands()}
        if name in ("lt", "lte", "gt", "gte"):
            return {name: operands()}
        if name == "internal.member_2":
            return {"in": operands()}
        if name in ("is_number", "is_array"):
            x = value(args[0])
            if e.get("negated"):
                if name == "is_number" and not isinstance(x, _Var):
                    return {"or": [{"lt": [x, 0]}, {"gte": [x, 0]}]}
                raise _unsupported(f"a type test ({name})")
            guards.append(_Guard(name, x))
            return None
        raise _unsupported(f"the built-in {name}")


def _implies(part: Condition, guard: str, key: str) -> bool:
    """True when a comparison in ``part`` makes the type guard on the value ``key`` needless."""
    if not isinstance(part, dict):
        return False
    name = op_of(part)
    args = part[name]
    if not isinstance(args, list):
        return False
    if guard == "is_array":
        return name == "in" and _key(args[1]) == key
    return name in ("lt", "lte", "gt", "gte") and any(_key(a) == key for a in args)


def condition_from_compile(compiled: dict[str, Any]) -> Condition:
    """Translates the response of ``POST /v1/compile`` (unknown ``input.resource``) to a
    condition of SPEC 11.3.

    It raises ``UnsupportedPlanError`` when the response has a term that the condition grammar
    cannot hold.
    """
    translator = _Translator(compiled)
    return translator.bodies(translator.result.get("queries") or [])


# The engine.


class OpaEngine:
    """The OPA engine adapter. See the module docstring."""

    def __init__(
        self,
        policy: Policy,
        *,
        url: str,
        package_name: str = "benchdog.authz",
        upload: bool = True,
        headers: dict[str, str] | None = None,
        timeout: float = 10.0,
    ) -> None:
        compiled = compile_rego(policy, package_name)
        self.module = compiled.module
        self._when = compiled.when
        self.package_name = package_name
        self._path = package_name.replace(".", "/")
        self._http = JsonHttp("OPA", url, headers, timeout)
        self._uploaded = not upload
        self._lock = threading.Lock()

    def _ready(self) -> None:
        """Puts the module on the server (``PUT /v1/policies``) one time, before the first call."""
        with self._lock:
            if self._uploaded:
                return
            self._http.send(
                "PUT",
                f"/v1/policies/{self._path}",
                self.module.encode("utf-8"),
                content_type="text/plain",
            )
            self._uploaded = True

    def _data(self, rule: str, payload: dict[str, Any]) -> Any:
        self._ready()
        got = self._http.post(f"/v1/data/{self._path}/{rule}", {"input": payload})
        if not isinstance(got, dict) or "result" not in got:
            raise RuntimeError(f"OPA: no decision from {self.package_name}.{rule}.")
        return got["result"]

    @staticmethod
    def _input(principal: Principal, action: str, kind: str, context: Context) -> dict[str, Any]:
        return {"principal": principal, "action": action, "kind": kind, "context": context}

    def check(
        self,
        principal: Principal,
        action: str,
        resource: Resource,
        context: Context | None = None,
    ) -> Decision:
        payload = self._input(principal, action, resource["kind"], context or {})
        decision: Decision = self._data("decision", {**payload, "resource": resource})
        return decision

    def check_many(
        self, principal: Principal, checks: list[Check], context: Context | None = None
    ) -> list[Decision]:
        return [self.check(principal, c["action"], c["resource"], context) for c in checks]

    def _rule_condition(self, rule: str, principal: Principal, context: Context) -> Condition:
        compiled = self._http.post(
            "/v1/compile",
            {
                "query": f"data.{self.package_name}.{self._when[rule]}",
                "input": {"principal": principal, "context": context},
                "unknowns": ["input.resource"],
            },
        )
        return condition_from_compile(compiled)

    def plan(
        self, principal: Principal, action: str, kind: str, context: Context | None = None
    ) -> QueryPlan:
        ctx = context or {}
        rows: list[DecisionRow] = []
        for row in self._data("rows", self._input(principal, action, kind, ctx)):
            step = row["step"]
            when: Condition = (
                self._rule_condition(row["name"], principal, ctx)
                if step in ("deny", "allow")
                else True
            )
            rows.append(DecisionRow(step, row["name"], step != "deny", when))
        return plan_from_rows(rows, principal, ctx)


def opa_engine(
    policy: Policy,
    *,
    url: str,
    package_name: str = "benchdog.authz",
    upload: bool = True,
    headers: dict[str, str] | None = None,
    timeout: float = 10.0,
) -> OpaEngine:
    """Makes the OPA engine for a policy.

    ``url`` is the OPA server, for example ``http://127.0.0.1:8181``. With ``upload`` (the
    default), the engine puts the generated module on the server before the first call. Set it
    to ``False`` when a bundle loads the module (``rego_module``). ``headers`` go on each
    request, for example ``Authorization`` for an OPA with token authentication.
    """
    return OpaEngine(
        policy,
        url=url,
        package_name=package_name,
        upload=upload,
        headers=headers,
        timeout=timeout,
    )
