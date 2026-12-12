"""The database of the app, through a Django connection."""

from collections.abc import Callable, Mapping, Sequence
from contextlib import AbstractContextManager
from datetime import UTC, datetime
from typing import Any, cast

from django.conf import settings
from django.db import connections, transaction

from .manifest import Row, Statement


class Db:
    """Runs SQL on one database of the app.

    The ledger SQL of this package and the statements of a Django manifest use `%s` for each
    parameter.
    """

    def __init__(self, alias: Callable[[], str] | None = None) -> None:
        self._alias = alias or (lambda: "default")

    @property
    def alias(self) -> str:
        return self._alias()

    @property
    def connection(self) -> Any:
        return connections[self.alias]

    @property
    def postgres(self) -> bool:
        return bool(self.connection.vendor == "postgresql")

    def select(self, sql: str, binds: Sequence[Any] = ()) -> list[Row]:
        """Rows as dicts with string keys."""
        with self.connection.cursor() as cursor:
            cursor.execute(sql, self._cast(binds))
            names = [column[0] for column in cursor.description]
            return [dict(zip(names, row, strict=True)) for row in cursor.fetchall()]

    def value(self, sql: str, binds: Sequence[Any] = ()) -> Any:
        rows = self.select(sql, binds)
        return next(iter(rows[0].values())) if rows else None

    def exec(self, sql: str, binds: Sequence[Any] = ()) -> int:
        """The number of rows that the statement changed."""
        with self.connection.cursor() as cursor:
            cursor.execute(sql, self._cast(binds))
            return int(cursor.rowcount)

    def run(self, statement: Statement, values: Mapping[str, Any] | None = None) -> list[Row]:
        """Runs a statement of a manifest. `values` has a value for each parameter name."""
        return self.select(statement["sql"], self._binds(statement, values))

    def run_update(self, statement: Statement, values: Mapping[str, Any] | None = None) -> int:
        return self.exec(statement["sql"], self._binds(statement, values))

    def transaction(self) -> AbstractContextManager[Any]:
        """A transaction, or a savepoint when a transaction is open."""
        return cast(AbstractContextManager[Any], transaction.atomic(using=self.alias))

    def has_table(self, name: str) -> bool:
        with self.connection.cursor() as cursor:
            return name in self.connection.introspection.table_names(cursor)

    def columns(self, table: str) -> set[str]:
        """The names of the columns of a table. A table that is not there has no columns."""
        with self.connection.cursor() as cursor:
            if table not in self.connection.introspection.table_names(cursor):
                return set()
            description = self.connection.introspection.get_table_description(cursor, table)
            return {column.name for column in description}

    def close(self) -> None:
        """Closes the connection of this thread."""
        self.connection.close()

    @staticmethod
    def _binds(statement: Statement, values: Mapping[str, Any] | None) -> list[Any]:
        return [(values or {})[name] for name in statement["binds"]]

    @staticmethod
    def _cast(binds: Sequence[Any]) -> list[Any]:
        return [_time(value) if isinstance(value, datetime) else value for value in binds]


def _time(value: datetime) -> datetime:
    """The ledger holds UTC. A database without time zones gets a naive UTC time."""
    if value.tzinfo is None:
        return value if not settings.USE_TZ else value.replace(tzinfo=UTC)
    return value.astimezone(UTC) if settings.USE_TZ else value.astimezone(UTC).replace(tzinfo=None)
