"""The admin API of Benchdog Migrate, as a Django view. The dashboard uses it.

Include `benchdog_migrate.django.urls` at `benchdog/api/migrate/`. The settings of the runtime
give the sign-in and the roles: `authenticate`, `role_for`, `environment` and `enqueue`
(see `Config`).

A viewer reads. An editor operates. An approver approves the request of a different person,
for the cut over and the cleanup.
"""

import json
import re
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Final

from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt

from .. import APPROVAL, GATES, RETREATS, ROLLBACK_FROM, behaviour, gate_open, next_phase
from .control import TERMINAL, Control
from .errors import MigrateError, Refused
from .ledger import utc_time
from .manifest import Row
from .verify import Verifier

if TYPE_CHECKING:
    from .runtime import Runtime

RANK: Final[Mapping[str, int]] = {"viewer": 1, "editor": 2, "approver": 3, "admin": 4}
ACTIONS: Final = (
    "advance",
    "retreat",
    "rollback",
    "pause",
    "resume",
    "retry",
    "ramp",
    "request",
    "withdraw",
    "approve",
    "verify",
    "backfill",
)
ATTEST: Final = ("referenceCount", "flagArchived", "scaffoldingRemoved")
SAFE_METHODS: Final = ("GET", "HEAD", "OPTIONS")

_DETAIL: Final = re.compile(r"/migrations/([^/]+)")
_ACTIONS: Final = re.compile(r"/migrations/([^/]+)/actions")


class Problem(Exception):
    """An error with an HTTP status and a code (application/problem+json)."""

    def __init__(
        self, status: int, code: str, message: str, extra: Mapping[str, Any] | None = None
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.extra = dict(extra or {})


class AdminApi:
    """The admin API of one runtime. `call` gives the answer to one request."""

    def __init__(self, runtime: "Runtime | None" = None) -> None:
        self._given = runtime

    @property
    def runtime(self) -> "Runtime":
        if self._given is not None:
            return self._given
        from . import runtime

        return runtime()

    def call(self, request: Any, path: str) -> HttpResponse:
        try:
            return self._route(request, "/" + path.strip("/"))
        except Problem as error:
            return _problem(error)
        except Refused as error:
            extra = {"refusal": error.code, "missing": error.missing}
            return _problem(Problem(409, "REFUSED", str(error), extra))
        except MigrateError as error:
            return _problem(Problem(422, "INVALID", str(error)))

    def _route(self, request: Any, path: str) -> HttpResponse:
        user = self._signed_in(request)
        method = request.method
        if method == "GET" and path == "/migrations":
            self._need(user, "viewer")
            return _json({"migrations": self._summaries()})
        found = _DETAIL.fullmatch(path)
        if method == "GET" and found:
            self._need(user, "viewer")
            return _json(self._detail(self._control(found[1]), user))
        found = _ACTIONS.fullmatch(path)
        if method == "POST" and found:
            return self._act(self._control(found[1]), user, _body(request))
        raise Problem(404, "NOT_FOUND", f"No route for {method} {path}")

    # --- The sign-in and the roles ---

    def _signed_in(self, request: Any) -> dict[str, Any]:
        authenticate = self.runtime.config.authenticate
        user = None
        # A form on another site can send the session cookie, but not a custom header. So a
        # write with no `Authorization` or `X-Benchdog-Source` header is not signed in (CSRF).
        safe = request.method in SAFE_METHODS or any(
            name in request.headers for name in ("Authorization", "X-Benchdog-Source")
        )
        if authenticate is not None and safe:
            user = authenticate(request)
        if not user:
            raise Problem(401, "UNAUTHENTICATED", "Sign in first")
        return {str(key): value for key, value in user.items()}

    def _can(self, user: Mapping[str, Any], wanted: str) -> bool:
        config = self.runtime.config
        actual = config.role_for(user, config.environment) if config.role_for else None
        return actual is not None and RANK.get(str(actual), 0) >= RANK[wanted]

    def _need(self, user: Mapping[str, Any], wanted: str) -> None:
        if not self._can(user, wanted):
            environment = self.runtime.config.environment
            raise Problem(403, "FORBIDDEN", f"This needs the {wanted} role in {environment}")

    # --- The answers ---

    def _control(self, id: str) -> Control:
        runtime = self.runtime
        manifest = runtime.manifests.get(id)
        if manifest is None:
            raise Problem(404, "NOT_FOUND", f'No migration "{id}"')
        if runtime.ledger.find(id) is None:
            raise Problem(404, "NOT_FOUND", f'The migration "{id}" is not in the ledger')
        return Control(runtime, manifest)

    def _summaries(self) -> list[dict[str, Any]]:
        runtime = self.runtime
        summaries = []
        for row in runtime.ledger.all():
            manifest = runtime.manifests.get(row["id"])
            if manifest is not None:
                summaries.append(self._summary(Control(runtime, manifest), row))
        return summaries

    def _summary(
        self, control: Control, row: Row, facts: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        manifest = control.manifest
        if facts is None:
            facts = control.facts(row)
        to = None if row["phase"] in TERMINAL else next_phase(row["phase"])
        gates = []
        if to is not None:
            gates = [
                {"name": gate, "open": gate_open(gate, facts, manifest.policy)}  # type: ignore[arg-type]
                for gate in GATES[to]
            ]
        job = self.runtime.ledger.job(manifest.id, "backfill")
        request = control.pending_request(row)
        return {
            "id": manifest.id,
            "phase": row["phase"],
            "status": row["status"],
            "readPercent": int(row["read_percent"]),
            "owner": manifest.owner,
            "deadline": manifest.deadline,
            "flag": manifest.flag,
            "shape": manifest.shape,
            "table": manifest.table,
            "phaseEnteredAt": _time(row["phase_entered_at"]),
            "next": to,
            "gates": gates,
            "needsApproval": to in APPROVAL,
            "pendingRequest": request
            and {
                "by": request["actor_id"],
                "to": request["to_phase"],
                "at": _time(request["at"]),
                "reason": request["reason"],
            },
            "backfill": job
            and {
                "status": job["status"],
                "rowsDone": int(job["rows_done"]),
                "rowsTotal": _int(job["rows_total"]),
                "throttleReason": job["throttle_reason"],
            },
        }

    def _detail(self, control: Control, user: Mapping[str, Any]) -> dict[str, Any]:
        row = control.row()
        manifest = control.manifest
        facts = control.facts(row)
        runtime = self.runtime
        ledger = runtime.ledger
        variant = runtime.variant(manifest, runtime.fresh_state(manifest.id), None)
        return {
            **self._summary(control, row, facts),
            "planHash": manifest.plan_hash,
            "source": {"table": manifest.table, "columns": manifest.source_columns},
            "target": {
                "table": manifest.data["target"]["table"],
                "columns": manifest.target_columns,
            },
            "policy": manifest.policy,
            "ramp": manifest.data["ramp"],
            "facts": facts,
            "behaviour": behaviour(row["phase"], row["status"], variant),
            "retreats": list(RETREATS.get(row["phase"], ())),
            "canRollback": row["phase"] in ROLLBACK_FROM,
            "jobs": [_job(job) for job in ledger.jobs(manifest.id, "backfill")[-10:]],
            "checks": [_check(check) for check in ledger.checks(manifest.id, 20)],
            "events": [_event(event) for event in ledger.events(manifest.id)],
            "auditValid": ledger.events_valid(manifest.id),
            "permissions": {
                "operate": self._can(user, "editor"),
                "approve": self._can(user, "approver"),
            },
        }

    # --- The actions ---

    def _act(self, control: Control, user: Mapping[str, Any], data: dict[str, Any]) -> HttpResponse:
        action = data.get("action")
        if action not in ACTIONS:
            raise Problem(422, "INVALID", f'"action" is one of: {", ".join(ACTIONS)}')
        self._need(user, "approver" if action == "approve" else "editor")
        actor = {"kind": "person", "id": str(user["id"])}
        why = _reason(data)
        given = data.get("attest")
        attest = {}
        if isinstance(given, dict):
            attest = {name: given[name] for name in ATTEST if name in given}
        if action == "advance":
            control.advance(actor, attest=attest, reason=why)
        elif action == "retreat":
            control.retreat("" if data.get("to") is None else str(data["to"]), actor, reason=why)
        elif action == "rollback":
            control.rollback(actor, reason=why)
        elif action == "ramp":
            control.ramp(data.get("percent"), actor, reason=why)  # type: ignore[arg-type]
        elif action == "request":
            control.request(actor, reason=why)
        elif action == "withdraw":
            control.withdraw(actor, reason=why)
        elif action == "approve":
            control.approve(actor, attest=attest, reason=why)
        elif action == "verify":
            direction = "reverse" if data.get("direction") == "reverse" else "forward"
            Verifier(self.runtime, control.manifest).run(direction)
        elif action == "backfill":
            self._enqueue(control)
        else:
            control.change(action, actor, reason=why)
        return _json(self._detail(control, user))

    def _enqueue(self, control: Control) -> None:
        enqueue = self.runtime.config.enqueue
        if enqueue is None:
            raise MigrateError(
                "This app has no job system for the backfill. "
                "Run `python manage.py benchdog_migrate backfill`."
            )
        enqueue(control.id)


def _json(body: Mapping[str, Any], status: int = 200) -> HttpResponse:
    return HttpResponse(json.dumps(body), status=status, content_type="application/json")


def _problem(error: Problem) -> HttpResponse:
    body = {
        "type": "about:blank",
        "title": str(error),
        "status": error.status,
        "code": error.code,
        **error.extra,
    }
    return HttpResponse(
        json.dumps(body), status=error.status, content_type="application/problem+json"
    )


def _body(request: Any) -> dict[str, Any]:
    text = request.body
    try:
        data = json.loads(text) if text else {}
    except ValueError:
        raise Problem(422, "INVALID", "The body is not JSON") from None
    if not isinstance(data, dict):
        raise Problem(422, "INVALID", "The body is a JSON object")
    return data


def _reason(data: Mapping[str, Any]) -> str:
    value = data.get("reason")
    if isinstance(value, str) and value.strip() and len(value) <= 1000:
        return value
    raise Problem(422, "INVALID", "A reason (1 to 1000 characters) is required")


def _time(value: Any) -> str | None:
    """A time of the ledger, as UTC text with milliseconds."""
    time = utc_time(value)
    if time is None:
        return None
    return f"{time.strftime('%Y-%m-%dT%H:%M:%S')}.{time.microsecond // 1000:03d}Z"


def _int(value: Any) -> int | None:
    return None if value is None else int(value)


def _job(job: Row) -> dict[str, Any]:
    return {
        "id": int(job["id"]),
        "status": job["status"],
        "rowsDone": int(job["rows_done"]),
        "rowsTotal": _int(job["rows_total"]),
        "batchSize": int(job["batch_size"]),
        "attempts": int(job["attempts"]),
        "throttleReason": job["throttle_reason"],
        "lastError": job["last_error"],
        "startedAt": _time(job["started_at"]),
        "finishedAt": _time(job["finished_at"]),
    }


def _check(check: Row) -> dict[str, Any]:
    return {
        "kind": check["kind"],
        "direction": check["direction"],
        "name": check["name"],
        "rowsCompared": int(check["rows_compared"]),
        "mismatches": int(check["mismatches"]),
        "sampleKeys": json.loads(check["sample_keys"] or "[]"),
        "ranAt": _time(check["ran_at"]),
    }


def _event(event: Row) -> dict[str, Any]:
    return {
        "action": event["action"],
        "fromPhase": event["from_phase"],
        "toPhase": event["to_phase"],
        "fromStatus": event["from_status"],
        "toStatus": event["to_status"],
        "actorKind": event["actor_kind"],
        "actorId": event["actor_id"],
        "approvedBy": event["approved_by"],
        "reason": event["reason"],
        "at": _time(event["at"]),
    }


def _view(request: Any, path: str = "") -> HttpResponse:
    return AdminApi().call(request, path)


# The view of `benchdog_migrate.django.urls`. The sign-in has the CSRF rule of its own.
api = csrf_exempt(_view)
