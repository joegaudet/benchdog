"""Query plans as filters for an ORM or a query builder (SPEC 11.7)."""

from collections.abc import Callable, Mapping
from typing import Any, Literal, Protocol, TypeAlias, TypeVar

from .condition import is_number, is_ref, op_of
from .types import Condition, Operand, QueryPlan, UnsupportedPlanError

T = TypeVar("T")

FilterOp: TypeAlias = Literal[
    "eq", "ne", "lt", "lte", "gt", "gte", "in", "notIn", "isNull", "notNull"
]
"""The comparisons that a filter builder makes."""

FilterFields: TypeAlias = Mapping[str, str] | Callable[[str], str | None]
"""The column for each reference: ``resource.id``, ``resource.tenant``,
``resource.attributes.<key>``."""

_FLIP: dict[str, FilterOp] = {"lt": "gt", "lte": "gte", "gt": "lt", "gte": "lte"}
_NEGATE: dict[str, FilterOp] = {"lt": "gte", "lte": "gt", "gt": "lte", "gte": "lt"}
_ORDER: dict[str, FilterOp] = {"lt": "lt", "lte": "lte", "gt": "gt", "gte": "gte"}


class FilterBuilder(Protocol[T]):
    """Makes the filter of one ORM or query builder (a Django ``Q``, a SQL ``WHERE``)."""

    def always(self) -> T: ...

    def never(self) -> T: ...

    def and_(self, parts: list[T]) -> T: ...

    def or_(self, parts: list[T]) -> T: ...

    def compare(self, field: str, op: FilterOp, value: Any = None) -> T:
        """``value`` is a scalar for eq, ne and the comparisons. It is a list for in and notIn.
        There is no value for isNull and notNull."""
        ...


def build_filter(plan: QueryPlan, fields: FilterFields, b: FilterBuilder[T]) -> T:
    """Turns a query plan (SPEC 11.7) into a filter.

    The negations go down to the comparisons. Each comparison gets the SQL form that gives the
    SPEC 11.3 result for a NULL column: a missing value is null, ``ne`` and ``not`` are true for
    null, and a comparison is false for null.

    Raises ``UnsupportedPlanError`` for a reference with no column, a comparison of two columns,
    or ``in`` with a column as the list. Then the host must check each record.
    """
    if plan == "always":
        return b.always()
    if plan == "never":
        return b.never()
    if isinstance(plan, str):
        raise UnsupportedPlanError(f"{plan!r} is not a query plan.")

    def column(ref: str) -> str:
        c = fields(ref) if callable(fields) else fields.get(ref)
        if not c:
            raise UnsupportedPlanError(f"No column for {ref}: the plan cannot be a filter.")
        return c

    def or_(parts: list[T]) -> T:
        if not parts:
            return b.never()
        return parts[0] if len(parts) == 1 else b.or_(parts)

    def and_(parts: list[T]) -> T:
        if not parts:
            return b.always()
        return parts[0] if len(parts) == 1 else b.and_(parts)

    def atom(op: str, x: Operand, y: Operand, positive: bool) -> T:
        if not is_ref(x) and not is_ref(y):
            raise UnsupportedPlanError("A comparison of two values is not a filter.")
        if is_ref(x) and is_ref(y):
            raise UnsupportedPlanError("A comparison of two columns is not a filter.")
        if op == "in":
            if not is_ref(x):
                raise UnsupportedPlanError("`in` with a column as the list is not a filter.")
            f = column(x["ref"])
            if not isinstance(y, list):
                return b.never() if positive else b.always()
            values = [v for v in y if v is not None]
            has_null = len(values) != len(y)
            if positive:
                return or_(
                    [
                        *([b.compare(f, "in", values)] if values else []),
                        *([b.compare(f, "isNull")] if has_null else []),
                    ]
                )
            if has_null:
                return and_(
                    [
                        *([b.compare(f, "notIn", values)] if values else []),
                        b.compare(f, "notNull"),
                    ]
                )
            if values:
                return or_([b.compare(f, "notIn", values), b.compare(f, "isNull")])
            return b.always()
        # Put the column on the left.
        o = op
        ref, value = x, y
        if not is_ref(x):
            ref, value = y, x
            o = _FLIP.get(op, op)
        f = column(ref["ref"])
        if isinstance(value, list):
            raise UnsupportedPlanError("A list value is not a filter.")
        if o in ("eq", "ne"):
            equal = (o == "eq") == positive
            if value is None:
                return b.compare(f, "isNull" if equal else "notNull")
            if equal:
                return b.compare(f, "eq", value)
            return or_([b.compare(f, "ne", value), b.compare(f, "isNull")])
        if o not in _ORDER:
            raise UnsupportedPlanError(f'"{op}" is not a condition of SPEC 11.3.')
        # lt, lte, gt, gte: false for a value that is not a number (SPEC 11.3).
        if not is_number(value):
            return b.never() if positive else b.always()
        if positive:
            return b.compare(f, _ORDER[o], value)
        return or_([b.compare(f, _NEGATE[o], value), b.compare(f, "isNull")])

    def walk(c: Condition, positive: bool) -> T:
        if isinstance(c, bool):
            return b.always() if c == positive else b.never()
        op = op_of(c)
        if op == "not":
            return walk(c["not"], not positive)
        if op in ("and", "or"):
            parts = [walk(x, positive) for x in c[op]]
            return and_(parts) if (op == "and") == positive else or_(parts)
        x, y = c[op]
        return atom(op, x, y, positive)

    return walk(plan["condition"], True)
