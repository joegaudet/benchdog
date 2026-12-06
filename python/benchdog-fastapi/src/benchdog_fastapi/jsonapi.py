"""Benchdog Authz on the JSON:API routes of millwork-fastapi (fastapi-jsonapi).

Install ``benchdog-fastapi[jsonapi]``. Only this module imports ``millwork_fastapi``. It imports
``millwork_fastapi`` before ``fastapi_jsonapi``, as millwork-fastapi needs.

```python
class InvoiceView(AuthzView):
    authz_columns = {"resource.tenant": null(), "resource.attributes.ownerId": Invoice.owner_id}
    authz_attributes = {"ownerId": "owner_id"}
    operation_dependencies = {Operation.ALL: OperationConfig(...)}
```

It is the FastAPI form of ``AuthzPermission`` in ``benchdog_django.authz.drf``:

- The base query of each read and each write gets the ``WHERE`` clause of
  ``scope(principal, "read", kind)``. Thus a list has only the rows that the principal can read,
  and a row that the principal cannot read is a 404.
- The detail ``GET`` checks ``read`` on the row. ``PATCH`` checks ``update`` and ``DELETE``
  checks ``delete``, before the change. A denial is a 403.
- ``POST`` checks ``create`` on a resource from the request body.
- With no principal, the response is 401.

The 401 and the 403 have the bodies of ``denied_body``, the same as each other Benchdog route.
"""

from millwork_fastapi import DataLayer, Operation, View  # first: before fastapi_jsonapi

# isort: split

from collections.abc import Mapping, Sequence
from typing import Any, ClassVar

from benchdog_authz import (
    Check,
    Context,
    Decision,
    Outcome,
    Principal,
    QueryPlan,
    Resource,
    UnsupportedPlanError,
    authorize,
)
from fastapi import Request
from fastapi_jsonapi.data_layers.base import BaseDataLayer
from fastapi_jsonapi.exceptions import InvalidType, ObjectNotFound
from fastapi_jsonapi.schema import BaseJSONAPIItemInSchema
from fastapi_jsonapi.storages.models_storage import models_storage
from fastapi_jsonapi.storages.schemas_storage import schemas_storage
from pydantic import BaseModel
from sqlalchemy import ColumnElement, Select, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from . import AuthzDenied, AuthzHost, _context, _host
from . import principal as request_principal
from .query import Column, model_resource, sql_filter

__all__ = ["OPERATION_ACTIONS", "AuthzDataLayer", "AuthzView"]

OPERATION_ACTIONS: dict[Operation, str] = {
    Operation.GET_LIST: "read",
    Operation.GET: "read",
    Operation.CREATE: "create",
    Operation.UPDATE: "update",
    Operation.DELETE: "delete",
    Operation.DELETE_LIST: "delete",
}
"""The action of each operation of fastapi-jsonapi."""

_LISTS = (Operation.GET_LIST, Operation.DELETE_LIST)
_ERROR: Decision = {"allow": False, "reason": "ERROR"}


class AuthzDataLayer(DataLayer):
    """The data layer of ``AuthzView``. It gives each row that it loads to the view for a
    check, before the view reads or changes the row. Subclass it for your own data layer."""

    def __init__(self, *args: Any, authz_view: "AuthzView", **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.authz_view = authz_view

    async def after_get_object(self, obj: Any, view_kwargs: dict[str, Any]) -> None:
        await super().after_get_object(obj, view_kwargs)
        if not await self.authz_view.authz_row(obj):
            raise self._not_found(view_kwargs)

    async def before_delete_objects(self, objects: list[Any], view_kwargs: dict[str, Any]) -> None:
        await self.authz_view.authz_rows("delete", objects)
        await super().before_delete_objects(objects, view_kwargs)

    def _not_found(self, view_kwargs: dict[str, Any]) -> ObjectNotFound:
        """The error of a missing row, with the same text. Thus a hidden row looks missing."""
        field = models_storage.get_object_id_field(self.resource_type)
        value = self.prepare_id_value(field, view_kwargs[self.url_id_field])
        bind = self.session.get_bind()
        condition = (field == value).compile(
            dialect=bind.dialect, compile_kwargs={"literal_binds": True}
        )
        return ObjectNotFound(detail=f"Resource {self.model.__name__} `{condition}` not found")


class AuthzView(View):
    """A millwork-fastapi ``View`` that asks Authz. Subclass it in place of ``View``.

    Set these class attributes:

    - ``authz_kind``: the kind of the resources. Default: the resource type.
    - ``authz_columns``: the column of each reference of a query plan, as for ``sql_filter``.
      Give the same values as ``authz_resource(row)``.
    - ``authz_attributes``: for ``POST``, the field of the body for each attribute of the
      resource. A field is an attribute or a relationship of the schema.

    ``authz_resource(row)`` gives the resource of a row. The default is ``model_resource``.
    ``authz_create_resource(data)`` gives the resource of a ``POST`` body.

    When the plan cannot be a filter (``UnsupportedPlanError``), the view checks each row with
    ``authz.can``. A list loads each row of the base query, and keeps the rows that the principal
    can read. A detail loads the row, and a row that the principal cannot read is a 404.
    """

    authz_kind: ClassVar[str | None] = None
    authz_columns: ClassVar[Mapping[str, Column]] = {}
    authz_attributes: ClassVar[Mapping[str, str]] = {}

    data_layer_cls = AuthzDataLayer

    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        if not issubclass(cls.data_layer_cls, AuthzDataLayer):
            raise TypeError(
                f"Benchdog Authz: the data layer of {cls.__name__} must be an AuthzDataLayer."
            )

    def __init__(self, *, request: Request, **kwargs: Any) -> None:
        super().__init__(request=request, **kwargs)
        self.authz_principal: Principal | None = None
        self._authz_context: Context = {}
        # True when the base query has the filter of the read plan.
        self._authz_filtered = False

    def authz_resource(self, row: Any) -> Resource:
        """The resource of a row. Default: ``model_resource(kind, row)``."""
        return model_resource(self._kind(), row)

    def authz_create_resource(self, data: BaseJSONAPIItemInSchema) -> Resource:
        """The resource of a ``POST`` body, for the ``create`` check.

        ``data`` is the body that fastapi-jsonapi validated. The kind is the kind of the view.
        ``authz_attributes`` gives the attributes: the value of an attribute of the body, or the
        id of a related resource (a string, or a list for a to-many relationship).
        """
        attributes = {key: self._field(data, name) for key, name in self.authz_attributes.items()}
        return {"kind": self._kind(), "attributes": attributes}

    async def handle_endpoint_dependencies(self, extra_view_deps: dict[str, Any]) -> dict[str, Any]:
        """The arguments of the data layer, with the read filter on the base query."""
        found = await request_principal(self.request)
        if found is None:
            raise AuthzDenied(Outcome(401))
        self.authz_principal = found
        self._authz_context = _context(self._host(), self.request)
        kwargs: dict[str, Any] = await super().handle_endpoint_dependencies(extra_view_deps)
        kwargs["authz_view"] = self
        if self.operation is not Operation.CREATE:
            # A POST does not use the base query.
            query: Select[Any] | None = kwargs.get("query")
            base = query if query is not None else select(self.model)
            kwargs["query"] = await self._read_scope(base, kwargs["session"])
        return kwargs

    async def process_create_object(
        self, dl: BaseDataLayer, data_create: BaseJSONAPIItemInSchema
    ) -> dict[str, Any]:
        """Checks ``create`` before the data layer makes the row."""
        if data_create.type != self.resource_type:
            raise InvalidType(
                detail=f"The type must be {self.resource_type!r}.", pointer="/data/type"
            )
        await self._require("create", self.authz_create_resource(data_create))
        response: dict[str, Any] = await super().process_create_object(dl, data_create)
        return response

    async def authz_row(self, row: Any) -> bool:
        """Checks a row that the data layer loaded, before the view reads or changes it.

        Gives ``False`` when the principal cannot read the row: the data layer then raises
        ``ObjectNotFound`` (404). Raises ``AuthzDenied`` (403) when the action of the operation
        is denied.
        """
        if self.operation is Operation.CREATE:
            # The view checked the body. The data layer loads the new row again for "include".
            return True
        resource = self.authz_resource(row)
        if not self._authz_filtered:
            if not (await self._decide("read", [resource]))[0]["allow"]:
                return False
            if self.operation is Operation.GET:
                return True
        await self._require(OPERATION_ACTIONS.get(self.operation, "read"), resource)
        return True

    async def authz_rows(self, action: str, rows: Sequence[Any]) -> None:
        """Checks ``action`` on each row. One denial raises ``AuthzDenied`` (403)."""
        decisions = await self._decide(action, [self.authz_resource(row) for row in rows])
        for decision in decisions:
            if not decision["allow"]:
                raise AuthzDenied(Outcome(403, decision))

    def _kind(self) -> str:
        return self.authz_kind or self.resource_type

    def _field(self, data: BaseJSONAPIItemInSchema, name: str) -> Any:
        """The value of a field of a body: an attribute, or the id of a related resource."""
        attributes: BaseModel = data.attributes
        if name in type(attributes).model_fields:
            return getattr(attributes, name)
        relationships = schemas_storage.get_relationships_info(self.resource_type, "create")
        if name not in relationships:
            raise ValueError(f"Benchdog Authz: {self.resource_type!r} has no field {name!r}.")
        linkage = getattr(getattr(data.relationships, name, None), "data", None)
        if isinstance(linkage, list):
            return [item.id for item in linkage]
        return linkage.id if linkage is not None else None

    def _host(self) -> AuthzHost:
        return _host(self.request)

    def _principal(self) -> Principal:
        if self.authz_principal is None:
            raise RuntimeError("Benchdog Authz: the view has no principal yet.")
        return self.authz_principal

    async def _read_scope(self, base: Select[Any], session: AsyncSession) -> Select[Any]:
        """The base query with the read filter. Without a filter, a list keeps the rows that
        ``authz.can`` allows, and a detail checks its row in the data layer."""
        clause = await self._read_filter()
        if clause is not None:
            self._authz_filtered = True
            return base.where(clause)
        if self.operation not in _LISTS:
            return base
        rows = (await session.execute(base)).unique().scalars().all()
        decisions = await self._decide("read", [self.authz_resource(row) for row in rows])
        ids = [
            models_storage.get_object_id(row, self.resource_type)
            for row, decision in zip(rows, decisions, strict=True)
            if decision["allow"]
        ]
        self._authz_filtered = True
        id_field = models_storage.get_object_id_field(self.resource_type)
        return base.where(id_field.in_(ids))

    async def _read_filter(self) -> ColumnElement[bool] | None:
        """The ``WHERE`` clause of the read plan, or ``None`` when the plan cannot be a filter.

        A failure of ``scope`` denies, with the reason ``ERROR``, as a failed check does.
        """
        try:
            plan: QueryPlan = await run_in_threadpool(
                self._host().authz.scope,
                self._principal(),
                "read",
                self._kind(),
                self._authz_context,
            )
        except UnsupportedPlanError:
            return None
        except Exception as exc:
            raise AuthzDenied(Outcome(403, _ERROR)) from exc
        try:
            return sql_filter(plan, self.authz_columns)
        except UnsupportedPlanError:
            return None

    async def _decide(self, action: str, resources: list[Resource]) -> list[Decision]:
        checks: list[Check] = [{"action": action, "resource": r} for r in resources]
        if not checks:
            return []
        decisions: list[Decision] = await run_in_threadpool(
            self._host().authz.can_many, self._principal(), checks, self._authz_context
        )
        return decisions

    async def _require(self, action: str, resource: Resource) -> None:
        outcome = await run_in_threadpool(
            authorize,
            self._host().authz,
            self._principal(),
            action,
            resource,
            self._authz_context,
        )
        if outcome.status != 200:
            raise AuthzDenied(outcome)
