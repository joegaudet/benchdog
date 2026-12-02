"""Flag evaluation (SPEC sections 4 and 5)."""

import random as _random
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from .bucket import bucket
from .expression import Scope, evaluate_expression, truthy
from .values import parse_time

BOOLEAN_VARIATIONS: list[dict[str, Any]] = [
    {"key": "off", "value": False},
    {"key": "on", "value": True},
]

Groups = Mapping[str, Callable[[dict[str, Any]], bool]]


@dataclass(frozen=True)
class Result:
    """The result of one evaluation (SPEC section 5.2)."""

    value: Any
    variation: str | None
    reason: str
    gate: str | None
    rule_id: str | None = None
    error_code: str | None = None

    def to_dict(self) -> dict[str, Any]:
        """The result as the vectors show it, with camelCase keys."""
        out: dict[str, Any] = {
            "value": self.value,
            "variation": self.variation,
            "reason": self.reason,
            "gate": self.gate,
        }
        if self.rule_id is not None:
            out["ruleId"] = self.rule_id
        if self.error_code is not None:
            out["errorCode"] = self.error_code
        return out


@dataclass(frozen=True)
class _Decision:
    variation: str
    reason: str
    gate: str
    rule_id: str | None = None


class InvalidFlag(Exception):
    """A flag serves a variation that it does not have."""


def apply_schedule(flag: dict[str, Any], now: float) -> dict[str, Any]:
    """The flag with each schedule step at or before ``now`` (seconds) applied (SPEC section 4).

    The applied steps leave the ``schedule`` list, and an empty list goes away.
    """
    steps = [
        (step, index, parse_time(step["at"])) for index, step in enumerate(flag.get("schedule", []))
    ]
    due = sorted(
        ((step, index, at) for step, index, at in steps if at is not None and at <= now),
        key=lambda s: (s[2], s[1]),
    )
    if not due:
        return flag
    result = {**flag, "gates": dict(flag.get("gates", {}))}
    for step, _index, _at in due:
        changes = step["set"]
        for key in ("enabled", "fallthrough"):
            if key in changes:
                result[key] = changes[key]
        result["gates"] = {**result["gates"], **changes.get("gates", {})}
    later = [step for step, _index, at in steps if at is not None and at > now]
    del result["schedule"]
    return {**result, "schedule": later} if later else result


class _Run:
    def __init__(
        self,
        flag_set: dict[str, Any],
        context: dict[str, Any],
        groups: Groups,
        now: float,
        rand: float,
    ):
        self.flags: dict[str, Any] = flag_set.get("flags", {})
        self.segments: dict[str, Any] = flag_set.get("segments", {})
        self.actor: dict[str, Any] | None = context.get("actor")
        member_of: list[str] | None = context.get("memberOf")
        # With memberOf in the context, only that list counts (SPEC section 5.5).
        self.groups: Groups = (
            groups if member_of is None else {name: lambda _: True for name in member_of}
        )
        self.now = now
        self.random = rand

    def inner(self, flag: dict[str, Any], visiting: list[str]) -> _Decision:
        return self._decide(apply_schedule(flag, self.now), visiting)

    def _decide(self, flag: dict[str, Any], visiting: list[str]) -> _Decision:
        keys = {v["key"] for v in flag.get("variations", BOOLEAN_VARIATIONS)}
        off = flag.get("offVariation", "off")
        on = flag.get("onVariation", "on")

        def result(variation: str, reason: str, gate: str, rule_id: str | None = None) -> _Decision:
            if variation not in keys:
                raise InvalidFlag(variation)
            return _Decision(variation, reason, gate, rule_id)

        if flag.get("enabled") is False:
            return result(off, "DISABLED", "disabled")
        for pre in flag.get("prerequisites", []):
            other = self.flags.get(pre["flag"])
            met = (
                other is not None
                and pre["flag"] not in visiting
                and self.inner(other, [*visiting, pre["flag"]]).variation == pre["variation"]
            )
            if not met:
                return result(off, "PREREQUISITE_FAILED", "prerequisite")

        gates: dict[str, Any] = flag.get("gates", {})
        actor = self.actor
        scope = Scope(flag["key"], actor, self.now, self.segments)
        if gates.get("boolean") is True:
            return result(on, "STATIC", "boolean")
        if actor is not None and actor["id"] in gates.get("actors", []):
            return result(on, "TARGETING_MATCH", "actor")
        if actor is not None and any(
            name in self.groups and self.groups[name](actor) is True
            for name in gates.get("groups", [])
        ):
            return result(on, "TARGETING_MATCH", "group")
        if gates.get("expression") is not None and truthy(
            evaluate_expression(gates["expression"], scope)
        ):
            return result(on, "TARGETING_MATCH", "expression")
        for rule in flag.get("rules", []):
            if truthy(evaluate_expression(rule["expression"], scope)):
                return self._serve(flag, rule["serve"], "rule", rule["id"], result)
        if (
            actor is not None
            and bucket(flag["key"] + actor["id"]) < gates.get("percentageOfActors", 0) * 1000
        ):
            return result(on, "SPLIT", "percentageOfActors")
        if self.random < gates.get("percentageOfTime", 0) / 100:
            return result(on, "SPLIT", "percentageOfTime")
        return self._serve(
            flag, flag.get("fallthrough", {"variation": off}), "fallthrough", None, result
        )

    def _serve(
        self,
        flag: dict[str, Any],
        target: dict[str, Any],
        gate: str,
        rule_id: str | None,
        result: Callable[[str, str, str, str | None], _Decision],
    ) -> _Decision:
        if "variation" in target:
            return result(
                target["variation"],
                "TARGETING_MATCH" if gate == "rule" else "DEFAULT",
                gate,
                rule_id,
            )
        if self.actor is None:
            return result(flag.get("offVariation", "off"), "DEFAULT", gate, rule_id)
        b = bucket(f"{flag['key']}:{rule_id or 'variant'}{self.actor['id']}")
        total = 0.0
        for item in target["rollout"]:
            total += item["weight"] * 1000
            if b < total:
                return result(item["variation"], "SPLIT", gate, rule_id)
        return result(target["rollout"][-1]["variation"], "SPLIT", gate, rule_id)


def evaluate(
    flag_set: dict[str, Any],
    key: str,
    context: dict[str, Any],
    default: Any,
    *,
    expected_type: str | None = None,
    groups: Groups | None = None,
    clock: Callable[[], float] = time.time,
    random: Callable[[], float] = _random.random,
) -> Result:
    """Evaluates one flag (SPEC section 5). It never raises: a problem gives ``default``."""
    flag = flag_set.get("flags", {}).get(key)
    if flag is None:
        return Result(default, None, "ERROR", None, error_code="FLAG_NOT_FOUND")
    if expected_type is not None and expected_type != flag.get("type", "boolean"):
        return Result(default, None, "ERROR", None, error_code="TYPE_MISMATCH")
    now = parse_time(context["now"]) if "now" in context else None
    run = _Run(
        flag_set,
        context,
        groups or {},
        clock() if now is None else now,
        context["random"] if "random" in context else random(),
    )
    try:
        decision = run.inner(flag, [key])
    except InvalidFlag:
        return Result(default, None, "ERROR", None, error_code="INVALID_FLAG")
    value = next(
        v["value"]
        for v in flag.get("variations", BOOLEAN_VARIATIONS)
        if v["key"] == decision.variation
    )
    return Result(value, decision.variation, decision.reason, decision.gate, decision.rule_id)
