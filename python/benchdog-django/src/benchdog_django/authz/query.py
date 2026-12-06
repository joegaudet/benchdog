"""A Django ``Q`` from a query plan (SPEC 11.7), with the null rules of SPEC 11.3."""

import functools
import operator
from typing import Any

from benchdog_authz import FilterFields, FilterOp, QueryPlan, build_filter
from django.db.models import Q

_LOOKUPS: dict[str, str] = {"lt": "lt", "lte": "lte", "gt": "gt", "gte": "gte", "in": "in"}


class QBuilder:
    """The filter builder of ``build_filter`` for the Django ORM.

    ``build_filter`` gives each comparison its SQL form. Thus this builder keeps the SQL
    meaning: ``ne`` and ``notIn`` are false for a NULL column. (A Django ``exclude`` is true
    for a NULL column, so the builder adds ``isnull=False``.)
    """

    def always(self) -> Q:
        return Q(pk__isnull=False)

    def never(self) -> Q:
        return Q(pk__in=[])

    def and_(self, parts: list[Q]) -> Q:
        return functools.reduce(operator.and_, parts)

    def or_(self, parts: list[Q]) -> Q:
        return functools.reduce(operator.or_, parts)

    def compare(self, field: str, op: FilterOp, value: Any = None) -> Q:
        if op == "isNull":
            return Q(**{f"{field}__isnull": True})
        if op == "notNull":
            return Q(**{f"{field}__isnull": False})
        if op == "eq":
            return Q(**{field: value})
        if op == "ne":
            return Q(**{f"{field}__isnull": False}) & ~Q(**{field: value})
        if op == "notIn":
            return Q(**{f"{field}__isnull": False}) & ~Q(**{f"{field}__in": value})
        return Q(**{f"{field}__{_LOOKUPS[op]}": value})


def q_filter(plan: QueryPlan, fields: FilterFields) -> Q:
    """The ``Q`` of a query plan, for ``queryset.filter(...)``.

    ``fields`` gives the model field (or a lookup path, for example ``owner__username``) of
    each reference: ``resource.id``, ``resource.tenant`` and ``resource.attributes.<key>``.
    Raises ``UnsupportedPlanError`` when a plan cannot be a filter. Then check each record.

    ```python
    plan = scope(request, "read", "invoice")
    fields = {"resource.id": "pk", "resource.attributes.ownerId": "owner_id"}
    Invoice.objects.filter(q_filter(plan, fields))
    ```
    """
    return build_filter(plan, fields, QBuilder())
