"""A SQLAlchemy ``WHERE`` from a query plan (SPEC 11.7), with the null rules of SPEC 11.3, and
the resource of a row. Install ``benchdog-fastapi[sqlalchemy]``."""

import operator
from collections.abc import Callable, Mapping
from typing import Any, TypeAlias

from benchdog_authz import FilterOp, QueryPlan, Resource, UnsupportedPlanError, build_filter
from sqlalchemy import ColumnElement, SQLColumnExpression, and_, false, inspect, or_, true

__all__ = ["Column", "Columns", "SQLAlchemyBuilder", "model_resource", "sql_filter"]

Column: TypeAlias = SQLColumnExpression[Any]
Columns: TypeAlias = Mapping[str, Column] | Callable[[str], Column | None]
"""The column of each name: a mapped attribute (``Invoice.owner_id``), a table column
(``invoices.c.owner_id``), a column of a select (``query.selected_columns.owner_id``) or any
column expression."""

_ORDER: dict[str, Callable[[Any, Any], ColumnElement[bool]]] = {
    "eq": operator.eq,
    "lt": operator.lt,
    "lte": operator.le,
    "gt": operator.gt,
    "gte": operator.ge,
}


class SQLAlchemyBuilder:
    """The filter builder of ``build_filter`` for SQLAlchemy. ``columns`` gives the column of
    each field name.

    ``build_filter`` gives each comparison its SQL form. Thus this builder keeps the SQL
    meaning: ``ne`` and ``notIn`` are false for a NULL column. (The builder adds
    ``IS NOT NULL``, so they are false and not NULL, as in the Django builder.)
    """

    def __init__(self, columns: Columns) -> None:
        self.columns = columns

    def find(self, field: str) -> Column | None:
        """The column of a field name, or ``None``."""
        if callable(self.columns):
            return self.columns(field)
        return self.columns.get(field)

    def column(self, field: str) -> Column:
        found = self.find(field)
        if found is None:
            raise UnsupportedPlanError(f"No column for {field}: the plan cannot be a filter.")
        return found

    def always(self) -> ColumnElement[bool]:
        return true()

    def never(self) -> ColumnElement[bool]:
        return false()

    def and_(self, parts: list[ColumnElement[bool]]) -> ColumnElement[bool]:
        return and_(*parts)

    def or_(self, parts: list[ColumnElement[bool]]) -> ColumnElement[bool]:
        return or_(*parts)

    def compare(self, field: str, op: FilterOp, value: Any = None) -> ColumnElement[bool]:
        c = self.column(field)
        if op == "isNull":
            return c.is_(None)
        if op == "notNull":
            return c.is_not(None)
        if op == "ne":
            return and_(c.is_not(None), c != value)
        if op == "in":
            return c.in_(value)
        if op == "notIn":
            return and_(c.is_not(None), c.not_in(value))
        return _ORDER[op](c, value)


def sql_filter(plan: QueryPlan, columns: Columns) -> ColumnElement[bool]:
    """The ``WHERE`` clause of a query plan, for ``select(...).where(...)``.

    ``columns`` gives the column of each reference: ``resource.id``, ``resource.tenant`` and
    ``resource.attributes.<key>``. Raises ``UnsupportedPlanError`` when a plan cannot be a
    filter. Then check each record.

    ```python
    plan = authz.scope(principal, "read", "invoice")
    columns = {"resource.id": Invoice.id, "resource.attributes.ownerId": Invoice.owner_id}
    session.scalars(select(Invoice).where(sql_filter(plan, columns)))
    ```
    """
    builder = SQLAlchemyBuilder(columns)
    # build_filter gives each reference that has a column to the builder by its own name.
    return build_filter(plan, lambda ref: ref if builder.find(ref) is not None else None, builder)


def model_resource(kind: str, row: object | None) -> Resource:
    """The resource of a SQLAlchemy row, for a check.

    With no row, the resource has only the kind. A row with an ``authz_resource()`` method gives
    its own resource. Any other row gives its primary key as the id, and no attributes.
    """
    if row is None:
        return {"kind": kind, "attributes": {}}
    custom = getattr(row, "authz_resource", None)
    if callable(custom):
        found: Resource = custom()
        return found
    key = inspect(row).mapper.primary_key_from_instance(row)
    if len(key) != 1 or key[0] is None:
        raise ValueError("Benchdog Authz: the row has no single primary key. Add authz_resource().")
    return {"kind": kind, "id": str(key[0]), "attributes": {}}
