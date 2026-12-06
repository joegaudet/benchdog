"""The flag store and the approval store on SQLAlchemy Core. Install
``benchdog-fastapi[sqlalchemy]``.

The stores use a blocking ``Engine``, as the flag client and the admin API do. The routes of
``benchdog_fastapi.flags`` call them in a thread. The tables are in ``benchdog_fastapi.models``.
"""

import json
import random
import time
from typing import Any

from benchdog.store import next_audit_entry
from sqlalchemy import Connection, Engine, Table, delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError, OperationalError

from .models import approvals_table, audit_entries_table, flags_table, segments_table

MAX_RETRIES = 20
CONFLICTS = ("locked", "deadlock", "could not serialize")


def _conflict(error: Exception) -> bool:
    """Did another writer take the same seq, or hold a lock?"""
    return isinstance(error, IntegrityError) or any(c in str(error).lower() for c in CONFLICTS)


def _load(connection: Connection, environment: str) -> dict[str, Any]:
    f, s = flags_table.c, segments_table.c
    flags = connection.execute(
        select(f.key, f.data).where(f.environment == environment).order_by(f.id)
    )
    segments = connection.execute(
        select(s.name, s.data).where(s.environment == environment).order_by(s.id)
    )
    return {
        "environment": environment,
        "flags": {row.key: json.loads(row.data) for row in flags},
        "segments": {row.name: json.loads(row.data) for row in segments},
    }


def _put(
    connection: Connection, table: Table, column: str, environment: str, name: str, data: str
) -> None:
    """Updates the row of a flag key or a segment name, or inserts it."""
    where = (table.c.environment == environment) & (table.c[column] == name)
    if connection.execute(update(table).where(where).values(data=data)).rowcount == 0:
        connection.execute(
            insert(table).values({"environment": environment, column: name, "data": data})
        )


class SQLAlchemyStore:
    """A Benchdog flag store on SQLAlchemy. Each write is one transaction: it reads the last
    audit entry, appends the next entry and applies the change. The unique ``(environment, seq)``
    stops two writers from taking the same seq, and the second writer tries again.

    ```python
    store = SQLAlchemyStore(create_engine("postgresql+psycopg://app@db/app"))
    ```
    """

    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def load(self, environment: str) -> dict[str, Any]:
        with self.engine.connect() as connection:
            return _load(connection, environment)

    def version(self, environment: str) -> str:
        a = audit_entries_table.c
        with self.engine.connect() as connection:
            last = connection.scalar(select(func.max(a.seq)).where(a.environment == environment))
        return str(last or 0)

    def write(
        self, environment: str, change: dict[str, Any], audit: dict[str, Any]
    ) -> dict[str, Any]:
        attempt = 0
        while True:
            try:
                with self.engine.begin() as connection:
                    return self._write(connection, environment, change, audit)
            except (IntegrityError, OperationalError) as error:
                attempt += 1
                if attempt > MAX_RETRIES or not _conflict(error):
                    raise
                time.sleep(random.random() * 0.01 * attempt)

    def _write(
        self,
        connection: Connection,
        environment: str,
        change: dict[str, Any],
        audit: dict[str, Any],
    ) -> dict[str, Any]:
        a = audit_entries_table.c
        data = connection.scalar(
            select(a.data).where(a.environment == environment).order_by(a.seq.desc()).limit(1)
        )
        last = json.loads(data) if data is not None else None
        flag_set = _load(connection, environment)
        entry = next_audit_entry(environment, last, flag_set, change, audit, time.time())
        # The entry goes in first: if another writer took this seq, the write stops here.
        connection.execute(
            insert(audit_entries_table).values(
                environment=environment, seq=entry["seq"], data=json.dumps(entry)
            )
        )
        kind = change["kind"]
        if kind == "putFlag":
            flag = change["flag"]
            _put(connection, flags_table, "key", environment, flag["key"], json.dumps(flag))
        elif kind == "deleteFlag":
            f = flags_table.c
            connection.execute(
                delete(flags_table).where(f.environment == environment, f.key == change["key"])
            )
        elif kind == "putSegment":
            data = json.dumps(change["expression"])
            _put(connection, segments_table, "name", environment, change["name"], data)
        else:
            s = segments_table.c
            connection.execute(
                delete(segments_table).where(s.environment == environment, s.name == change["name"])
            )
        return entry

    def audit_log(self, environment: str) -> list[dict[str, Any]]:
        a = audit_entries_table.c
        with self.engine.connect() as connection:
            rows = connection.scalars(
                select(a.data).where(a.environment == environment).order_by(a.seq)
            )
            return [json.loads(data) for data in rows]


def _approval(state: str, data: str) -> dict[str, Any]:
    approval: dict[str, Any] = json.loads(data)
    return {**approval, "state": state}


class SQLAlchemyApprovalStore:
    """Approval requests on SQLAlchemy, so that each process of the app sees them."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def create(self, approval: dict[str, Any]) -> None:
        with self.engine.begin() as connection:
            connection.execute(
                insert(approvals_table).values(
                    environment=approval["environment"],
                    uid=approval["id"],
                    state=approval["state"],
                    requested_at=approval["requestedAt"],
                    data=json.dumps(approval),
                )
            )

    def get(self, environment: str, id: str) -> dict[str, Any] | None:
        a = approvals_table.c
        with self.engine.connect() as connection:
            row = connection.execute(
                select(a.state, a.data).where(a.environment == environment, a.uid == id)
            ).first()
        return _approval(row.state, row.data) if row else None

    def list(self, environment: str, state: str | None = None) -> list[dict[str, Any]]:
        a = approvals_table.c
        query = select(a.state, a.data).where(a.environment == environment)
        if state is not None:
            query = query.where(a.state == state)
        with self.engine.connect() as connection:
            rows = connection.execute(query.order_by(a.requested_at, a.id))
            return [_approval(row.state, row.data) for row in rows]

    def decide(self, environment: str, id: str, decision: dict[str, Any]) -> dict[str, Any] | None:
        a = approvals_table.c
        with self.engine.begin() as connection:
            row = connection.execute(
                select(a.id, a.state, a.data).where(
                    a.environment == environment, a.uid == id, a.state == "pending"
                )
            ).first()
            if row is None:
                return None
            approval = {**_approval(row.state, row.data), **decision}
            # The update checks the state again, so only one of two deciders changes the row.
            changed = connection.execute(
                update(approvals_table)
                .where(a.id == row.id, a.state == "pending")
                .values(state=approval["state"], data=json.dumps(approval))
            )
            return approval if changed.rowcount else None

    def set_state(self, environment: str, id: str, state: str) -> None:
        a = approvals_table.c
        with self.engine.begin() as connection:
            connection.execute(
                update(approvals_table)
                .where(a.environment == environment, a.uid == id)
                .values(state=state)
            )
