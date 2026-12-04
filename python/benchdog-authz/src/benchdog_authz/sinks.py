"""Decision sinks, the tracer port and the store roles."""

import math
import random as _random
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from .types import Context, Decision, Policy, Principal, Resource, RoleDefinition


@dataclass(frozen=True)
class DecisionEvent:
    """One check and its decision. ``Authz`` gives it to the ``on_decision`` hook."""

    principal: Principal
    action: str
    resource: Resource
    context: Context
    decision: Decision


class SpanLike(Protocol):
    def set_attribute(self, key: str, value: str | int | float | bool) -> object: ...

    def end(self) -> object: ...


class TracerLike(Protocol):
    """The OpenTelemetry tracer API that ``Authz`` uses (``trace.get_tracer("...")``)."""

    def start_span(
        self, name: str, *, attributes: dict[str, str | int | float | bool] | None = None
    ) -> SpanLike: ...


def sampled_decisions(
    send: Callable[[DecisionEvent], object],
    *,
    denials_per_second: int = 100,
    allow_rate: float = 0.0,
    clock: Callable[[], float] = time.time,
    random: Callable[[], float] = _random.random,
) -> Callable[[DecisionEvent], None]:
    """An ``on_decision`` hook that sends decisions to a sink, for example a log (decision 16).

    It sends the denials, with a limit for each second. It sends a part of the allows:
    ``allow_rate`` is from 0 to 1. ``clock`` gives the time in seconds since the epoch.
    """
    state = {"second": -1, "count": 0}

    def hook(event: DecisionEvent) -> None:
        if event.decision["allow"]:
            if allow_rate > 0 and random() < allow_rate:
                send(event)
            return
        now = math.floor(clock())
        if now != state["second"]:
            state["second"] = now
            state["count"] = 0
        state["count"] += 1
        if state["count"] <= denials_per_second:
            send(event)

    return hook


def policy_with_store_roles(policy: Policy, roles: dict[str, RoleDefinition]) -> Policy:
    """The policy with the roles of the store. A store role takes the place of a code role."""
    return {"roles": {**policy["roles"], **roles}, "rules": policy["rules"]}
