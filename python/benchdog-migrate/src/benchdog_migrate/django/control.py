"""The phase control of one migration."""

import json
import math
from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any, Final, cast

from .. import AUTOMATION_OK, next_phase, transition
from ..types import MigrationState, TransitionRequest
from .errors import MigrateError, Refused
from .hooks import model_of
from .ledger import utc_time
from .manifest import Manifest, Row

if TYPE_CHECKING:
    from .runtime import Runtime

AUTOMATION: Final[Mapping[str, str]] = {"kind": "automation", "id": "benchdog-migrate"}
DRAIN_FACTOR: Final = 5


class Control:
    """It reads the facts, asks the phase machine, and writes the result to the ledger."""

    def __init__(self, runtime: "Runtime", manifest: Manifest) -> None:
        self._runtime = runtime
        self.manifest = manifest

    @property
    def id(self) -> str:
        return self.manifest.id

    def row(self) -> Row:
        row = self._ledger.find(self.id)
        if row is None:
            raise MigrateError(
                f"The migration {self.id} is not in the ledger. Run `benchdog_migrate plan`."
            )
        return cast(Row, row)

    def register(self, actor: Mapping[str, Any]) -> Row:
        """Adds the migration to the ledger. A plan can change only before the expand."""
        found: Row | None = self._ledger.find(self.id)
        if found is None:
            return cast(Row, self._ledger.create(self.manifest, actor))
        if found["plan_hash"] == self.manifest.plan_hash:
            return found
        if found["phase"] != "planned":
            raise MigrateError(f"The plan of {self.id} changed after the migration started.")
        self._ledger.replan(self.manifest)
        return self.row()

    def advance(
        self,
        actor: Mapping[str, Any],
        approval: str | None = None,
        attest: Mapping[str, Any] | None = None,
        reason: str | None = None,
    ) -> dict[str, Any]:
        from .backfill import BackfillRunner

        current = self.row()
        to = next_phase(current["phase"])
        if to == "verifying" and current["status"] == "active" and actor["kind"] == "person":
            BackfillRunner(self._runtime, self.manifest).finalize(actor["id"])
            current = self.row()
        request: dict[str, Any] = {
            "action": "advance",
            "to": to,
            "actor": actor,
            "facts": self.facts(current, attest),
        }
        if approval:
            request["approval"] = {"by": approval}
        return self._commit(current, request, reason)

    def auto_advance(self) -> dict[str, Any] | None:
        """Automation takes the next edge when the phase machine permits it.

        It gives None when the phase machine does not permit it.
        """
        current = self.row()
        to = next_phase(current["phase"])
        if to not in AUTOMATION_OK:
            return None
        request = {
            "action": "advance",
            "to": to,
            "actor": AUTOMATION,
            "facts": self.facts(current),
        }
        try:
            return self._commit(current, request, None)
        except Refused:
            return None

    def retreat(
        self, to: str, actor: Mapping[str, Any], reason: str | None = None
    ) -> dict[str, Any]:
        return self._commit(self.row(), {"action": "retreat", "to": to, "actor": actor}, reason)

    def rollback(self, actor: Mapping[str, Any], reason: str | None = None) -> dict[str, Any]:
        return self._commit(self.row(), {"action": "rollback", "actor": actor}, reason)

    def change(
        self, action: str, actor: Mapping[str, Any], reason: str | None = None
    ) -> dict[str, Any]:
        """The actions that change only the status: pause, resume, fail and retry."""
        return self._commit(self.row(), {"action": action, "actor": actor}, reason)

    def ramp(self, percent: int, actor: Mapping[str, Any], reason: str | None = None) -> int:
        """Sets the percent of the reads that use the new side, in the reads_ramping phase."""
        current = self.row()
        if actor["kind"] != "person":
            raise Refused({"code": "person_required"})
        if current["phase"] != "reads_ramping" or current["status"] != "active":
            raise Refused({"code": "not_ramping"})
        if isinstance(percent, bool) or not isinstance(percent, int) or not 0 <= percent <= 100:
            raise MigrateError("The percent must be a whole number from 0 to 100.")
        self._ledger.ramp(self.id, percent, actor, reason=reason)
        self._runtime.expire(self.id)
        return percent

    def facts(
        self, current: Row | None = None, attest: Mapping[str, Any] | None = None
    ) -> dict[str, Any]:
        """The facts of the gates (SPEC phases).

        `attest` has the facts that the database does not show: referenceCount, flagArchived and
        scaffoldingRemoved.
        """
        current = current or self.row()
        attest = attest or {}
        manifest = self.manifest
        entered = cast(datetime, utc_time(current["phase_entered_at"]))
        job: Row | None = self._ledger.job(self.id, "backfill")
        done = utc_time(job["finished_at"]) if job and job["status"] == "succeeded" else None
        reverse_checks = self._ledger.latest_checks(
            self.id, kind="full_diff", direction="reverse", since=entered
        )
        reverse = reverse_checks[0] if reverse_checks else None
        columns = self._db.columns(manifest.table)
        soak = 0.0
        if current["phase"] == "soaking":
            hours = (self._ledger.now() - entered).total_seconds() / 3600.0
            soak = math.floor(hours * 1000) / 1000
        return {
            **self._offline_facts(done),
            **self._writer_facts(),
            "expandApplied": all(column in columns for column in manifest.target_columns),
            "jobs": self._job_counts(),
            "rowsRemaining": self._rows_remaining(current, job),
            "shadow": self._ledger.counter(
                self.id, kind="shadow", direction="forward", since=entered
            ),
            "readPercent": int(current["read_percent"]),
            "reverseVerifyRunning": reverse is not None,
            "soakHoursElapsed": soak,
            "reverseMismatches": int(reverse["mismatches"]) if reverse else None,
            "referenceCount": attest.get("referenceCount"),
            "cleanupDeployed": self._cleanup_deployed(),
            "dropApplied": not any(column in columns for column in manifest.source_columns),
            "flagArchived": attest.get("flagArchived") is True,
            "scaffoldingRemoved": attest.get("scaffoldingRemoved") is True,
        }

    @property
    def _db(self) -> Any:
        return self._runtime.db

    @property
    def _ledger(self) -> Any:
        return self._runtime.ledger

    def _commit(
        self, current: Row, request: Mapping[str, Any], reason: str | None
    ) -> dict[str, Any]:
        state = {"phase": current["phase"], "status": current["status"]}
        result = cast(
            dict[str, Any],
            transition(
                cast(MigrationState, state),
                cast(TransitionRequest, request),
                self.manifest.policy,
            ),
        )
        if not result["ok"]:
            raise Refused(result)
        with self._db.transaction():
            applied = self._ledger.apply(
                self.id,
                action=request["action"],
                origin=state,
                to={"phase": result["phase"], "status": result["status"]},
                actor=request["actor"],
                approved_by=(request.get("approval") or {}).get("by"),
                reason=reason,
                read_percent=self._read_percent(request, result),
            )
            if not applied:
                raise Refused({"code": "conflict"})
            self._effects(request, result)
        self._runtime.expire(self.id)
        return result

    @staticmethod
    def _read_percent(request: Mapping[str, Any], result: Mapping[str, Any]) -> int | None:
        if result["phase"] == "cut_over" and request["action"] == "advance":
            return 100
        moved = request["action"] in ("advance", "retreat")
        if result["phase"] in ("verifying", "reads_ramping") and moved:
            return 0
        return None

    def _effects(self, request: Mapping[str, Any], result: Mapping[str, Any]) -> None:
        if result["phase"] == "backfilling" and request["action"] in ("advance", "retreat"):
            self._ledger.cancel_jobs(self.id, "backfill")
            self._ledger.create_job(self.id, "backfill", batch_size=self.manifest.backfill["batch"])
            self._ledger.finalized_by(self.id, None)
        elif request["action"] == "retry":
            self._ledger.retry_jobs(self.id)

    def _writer_facts(self) -> dict[str, Any]:
        now = self._ledger.now()
        ttl = self._runtime.config.writer_ttl
        live = self._ledger.writers(self.id, since=now - timedelta(seconds=ttl))
        recent = self._ledger.writers(self.id, since=now - timedelta(seconds=ttl * DRAIN_FACTOR))
        return {
            "writers": {
                "registered": len(live),
                "ready": sum(1 for writer in live if _truthy(writer["dual_write_ready"])),
            },
            "oldBuildsDrained": all(_truthy(writer["dual_write_ready"]) for writer in recent),
        }

    def _job_counts(self) -> dict[str, int]:
        jobs = [
            job for job in self._ledger.jobs(self.id, "backfill") if job["status"] != "cancelled"
        ]
        return {
            "total": len(jobs),
            "succeeded": sum(1 for job in jobs if job["status"] == "succeeded"),
        }

    def _rows_remaining(self, current: Row, job: Row | None) -> int | None:
        """After the finalize pass, each row that comes is a dual write: no rows remain."""
        if job is None:
            return None
        if job["status"] == "succeeded" and current["finalized_by"]:
            return 0
        low = json.loads(job["cursor"]) if job["cursor"] else None
        if low is None:
            return int(self._db.run(self.manifest.statement("total"))[0]["n"])
        return int(self._db.run(self.manifest.statement("remaining"), {"lo": low})[0]["n"])

    def _offline_facts(self, done: datetime | None) -> dict[str, Any]:
        """The checks count only when they ran after the end of the backfill."""
        if done is None:
            return {"invariantsPassed": False, "offlineMismatches": None, "fullDiffPassed": False}
        policy = self.manifest.policy
        checks = self._ledger.latest_checks(
            self.id, kind="invariant", direction="forward", since=done
        )
        diffs = self._ledger.latest_checks(
            self.id, kind="full_diff", direction="forward", since=done
        )
        diff = diffs[0] if diffs else None
        total = sum(int(check["mismatches"]) for check in checks)
        offline: int | None = total
        if policy["fullDiff"]:
            offline = int(diff["mismatches"]) + total if diff else None
        passed = all(
            any(
                check["name"] == invariant["name"] and int(check["mismatches"]) == 0
                for check in checks
            )
            for invariant in self.manifest.invariants
        )
        return {
            "invariantsPassed": passed,
            "offlineMismatches": offline,
            "fullDiffPassed": diff is not None
            and int(diff["mismatches"]) <= policy["offlineBudget"],
        }

    def _cleanup_deployed(self) -> bool:
        """The cleanup is live when the model has no field for an old column."""
        model = model_of(self.manifest)
        if model is None:
            return False
        columns = {field.column for field in model._meta.concrete_fields}
        return not any(column in columns for column in self.manifest.source_columns)


def _truthy(value: Any) -> bool:
    return value in (True, 1, "t", "true")
