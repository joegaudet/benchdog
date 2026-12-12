"""The offline checks: the invariants of the plan and the full diff of the two sides."""

from collections.abc import Iterator
from typing import TYPE_CHECKING, Any

from .. import compare_values
from .errors import MigrateError
from .hooks import Sync
from .manifest import Hook, Manifest, Row
from .runtime import plain

if TYPE_CHECKING:
    from .runtime import Runtime


class Verifier:
    """Runs the checks of a migration and writes a row for each one."""

    def __init__(self, runtime: "Runtime", manifest: Manifest) -> None:
        self._runtime = runtime
        self._manifest = manifest
        self._sync = Sync(runtime, manifest)

    def run(self, direction: str = "forward") -> list[dict[str, Any]]:
        """Runs the checks of a direction.

        The forward direction compares the new side with the transform of the old side.
        """
        results = self.invariants() if direction == "forward" else []
        if self._manifest.policy["fullDiff"] or direction == "reverse":
            results.append(self.full_diff(direction))
        return results

    def invariants(self) -> list[dict[str, Any]]:
        results = []
        for invariant in self._manifest.invariants:
            name = invariant["name"]
            mismatches = int(self._db.run(self._manifest.statement(name))[0]["n"])
            keys = []
            if mismatches:
                keys = [row["k"] for row in self._db.run(self._manifest.statement(f"{name}Keys"))]
            results.append(
                self._record("invariant", "forward", self._total(), mismatches, keys, name)
            )
        return results

    def full_diff(self, direction: str) -> dict[str, Any]:
        hook = self._manifest.hook(direction)
        if hook is None and not self._manifest.has_statement(f"diff{direction.capitalize()}"):
            raise MigrateError(f"The plan of {self._manifest.id} has no {direction} transform.")
        compared = 0
        mismatches = 0
        keys: list[Any] = []
        for low, high in self._ranges():
            if hook:
                count, bad, sample = self._diff_hook(low, high, hook, direction)
            else:
                count, bad, sample = self._diff_sql(low, high, direction)
            compared += count
            mismatches += bad
            keys.extend(sample)
        # The database counts the mismatches of an expression transform, not the rows.
        rows = compared if hook else self._total()
        return self._record("full_diff", direction, rows, mismatches, keys)

    @property
    def _db(self) -> Any:
        return self._runtime.db

    def _total(self) -> int:
        return int(self._db.run(self._manifest.statement("total"))[0]["n"])

    def _record(
        self,
        kind: str,
        direction: str,
        compared: int,
        mismatches: int,
        keys: list[Any],
        name: str | None = None,
    ) -> dict[str, Any]:
        self._runtime.ledger.add_check(
            self._manifest.id,
            kind=kind,
            direction=direction,
            name=name,
            rows_compared=compared,
            mismatches=mismatches,
            sample_keys=keys,
        )
        return {
            "kind": kind,
            "direction": direction,
            "name": name,
            "rowsCompared": compared,
            "mismatches": mismatches,
            "sampleKeys": keys[:20],
        }

    def _ranges(self) -> Iterator[tuple[Any, Any]]:
        size = self._manifest.backfill["batch"]
        low = None
        while True:
            statement = "rangeEndFirst" if low is None else "rangeEnd"
            binds = {"lo": low, "limit": size}
            high = self._db.run(self._manifest.statement(statement), binds)[0]["hi"]
            if high is None:
                return
            yield low, high
            low = high

    def _diff_sql(self, low: Any, high: Any, direction: str) -> tuple[int, int, list[Any]]:
        suffix = "First" if low is None else ""
        binds = {"lo": low, "hi": high}
        name = f"diff{direction.capitalize()}"
        bad = int(self._db.run(self._manifest.statement(f"{name}{suffix}"), binds)[0]["n"])
        sample = []
        if bad:
            rows = self._db.run(self._manifest.statement(f"{name}Keys{suffix}"), binds)
            sample = [row["k"] for row in rows]
        return 0, bad, sample

    def _diff_hook(
        self, low: Any, high: Any, hook: Hook, direction: str
    ) -> tuple[int, int, list[Any]]:
        suffix = "First" if low is None else ""
        binds = {"lo": low, "hi": high}
        rows = self._db.run(self._manifest.statement(f"selectRange{suffix}"), binds)
        bad = [row for row in rows if not self._same(row, hook, direction)]
        return len(rows), len(bad), [row[self._manifest.key] for row in bad]

    def _same(self, row: Row, hook: Hook, direction: str) -> bool:
        names = (self._manifest.key, *self._manifest.reads(direction))
        values = hook({name: row[name] for name in names})
        return all(
            compare_values(
                plain(self._sync.pick(values, column)), plain(row[column]), self._manifest.compare
            )
            for column in self._manifest.writes(direction)
        )
