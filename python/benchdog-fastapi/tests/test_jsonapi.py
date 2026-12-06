"""Authz on the JSON:API routes of millwork-fastapi (``benchdog_fastapi.jsonapi``), with a real
millwork-fastapi app on aiosqlite, and on PostgreSQL when ``BENCHDOG_TEST_POSTGRES_URL`` is set."""

from benchdog_fastapi.jsonapi import AuthzView  # first: it imports millwork_fastapi

# isort: split

import json
import re
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, Any, ClassVar

import httpx
import pytest
from benchdog_authz import (
    Check,
    Context,
    Decision,
    DecisionEvent,
    Grant,
    MemoryEngine,
    MemoryGrantStore,
    Policy,
    Principal,
    QueryPlan,
    Resource,
    UnsupportedPlanError,
    create_authz,
)
from databases import DATABASES, async_engine_for
from fastapi import Depends, FastAPI, Request
from fastapi_jsonapi.atomic.prepared_atomic_operation import atomic_dependency_handlers
from millwork_fastapi import (
    ApplicationBuilder,
    BaseModel,
    Operation,
    OperationConfig,
    RelationshipInfo,
    View,
)
from pydantic import ConfigDict
from sqlalchemy import ForeignKey, func, null, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from benchdog_fastapi import setup_authz
from benchdog_fastapi.query import Column

pytestmark = pytest.mark.anyio

JSONAPI = "application/vnd.api+json"


class Base(DeclarativeBase):
    pass


class Customer(Base):
    __tablename__ = "jsonapi_customers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]


class Invoice(Base):
    __tablename__ = "jsonapi_invoices"
    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str]
    amount: Mapped[int]
    owner: Mapped[str]
    paid: Mapped[bool] = mapped_column(default=False)
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("jsonapi_customers.id"))
    customer: Mapped[Customer | None] = relationship()

    def authz_resource(self) -> Resource:
        return {
            "kind": "invoice",
            "id": str(self.id),
            "attributes": {"ownerId": self.owner, "paid": self.paid},
        }


class CustomerSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str


class InvoiceSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: str
    amount: int
    owner: str
    paid: bool = False
    customer: Annotated[CustomerSchema | None, RelationshipInfo(resource_type="customer")] = None


COLUMNS: dict[str, Column] = {
    "resource.tenant": null(),  # No tenant column: no row has a tenant.
    "resource.attributes.ownerId": Invoice.owner,
    "resource.attributes.paid": Invoice.paid,
}


def _ref(name: str) -> dict[str, str]:
    return {"ref": name}


POLICY: Policy = {
    "roles": {
        "viewer": {"permissions": ["invoice.read"]},
        "admin": {"permissions": ["invoice.*"]},
    },
    "rules": [
        {
            "name": "owner-edits-own",
            "effect": "allow",
            "permissions": ["invoice.read", "invoice.update", "invoice.create"],
            "when": {"eq": [_ref("resource.attributes.ownerId"), _ref("principal.id")]},
        },
        {
            "name": "keep-paid",
            "effect": "deny",
            "permissions": ["invoice.update", "invoice.delete"],
            "when": {"eq": [_ref("resource.attributes.paid"), True]},
        },
        {
            "name": "closed-customer",
            "effect": "deny",
            "permissions": ["invoice.create"],
            "when": {"eq": [_ref("resource.attributes.customerId"), "3"]},
        },
    ],
}

USERS: dict[str, Principal] = {
    "val": {"id": "val", "kind": "user", "roles": ["viewer"], "attributes": {}},
    "olga": {"id": "olga", "kind": "user", "roles": [], "attributes": {}},
    "ada": {"id": "ada", "kind": "user", "roles": ["admin"], "attributes": {}},
    "broken": {"id": "broken", "kind": "user", "roles": ["viewer"], "attributes": {}},
}

# id, number, amount, owner, paid, customer. The host's base query leaves out A-0 (amount 0).
INVOICES = [
    (1, "A-1", 100, "olga", False, 1),
    (2, "A-2", 250, "olga", True, 2),
    (3, "B-1", 300, "val", False, 1),
    (4, "B-2", 50, "zed", False, 3),
    (5, "A-3", 400, "olga", False, 2),
    (6, "A-0", 0, "olga", False, 1),
]


class Grants(MemoryGrantStore):
    """Fails for the subject ``broken``."""

    def grants_for(self, subject: str) -> list[Grant]:
        if subject == "broken":
            raise RuntimeError("the grant store is down")
        return super().grants_for(subject)


class NoPlanEngine(MemoryEngine):
    """An engine that cannot make a plan, as OpenFGA for a rule on the resource."""

    def plan(
        self, principal: Principal, action: str, kind: str, context: Context | None = None
    ) -> QueryPlan:
        raise UnsupportedPlanError("no partial evaluation")

    def check_many(
        self, principal: Principal, checks: list[Check], context: Context | None = None
    ) -> list[Decision]:
        return [self.check(principal, c["action"], c["resource"], context) for c in checks]


def make_app(
    engine: AsyncEngine,
    columns: dict[str, Column],
    checks: list[str],
    *,
    no_plan: bool = False,
) -> FastAPI:
    """The app: invoices with Authz, and customers with no Authz. Each check of Authz goes into
    ``checks`` as "<action> <id>"."""
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def get_session() -> AsyncIterator[AsyncSession]:
        async with sessions() as db:
            yield db

    class Dependencies(BaseModel):
        model_config = ConfigDict(arbitrary_types_allowed=True)

        session: AsyncSession = Depends(get_session)

    def data_layer_kwargs(view: View, dto: Dependencies) -> dict[str, Any]:
        query = select(view.model)
        if view.model is Invoice:
            query = query.where(Invoice.amount > 0)  # A filter of the host.
        return {"session": dto.session, "query": query}

    def operations() -> dict[Operation, OperationConfig]:
        return {
            Operation.ALL: OperationConfig(
                dependencies=Dependencies, prepare_data_layer_kwargs=data_layer_kwargs
            )
        }

    class InvoiceView(AuthzView):
        authz_columns = columns
        authz_attributes: ClassVar[dict[str, str]] = {
            "ownerId": "owner",
            "customerId": "customer",
        }
        operation_dependencies: ClassVar[dict[Operation, OperationConfig]] = operations()

    class CustomerView(View):
        operation_dependencies: ClassVar[dict[Operation, OperationConfig]] = operations()

    app = FastAPI()
    policy_engine = NoPlanEngine(POLICY) if no_plan else MemoryEngine(POLICY)

    def on_decision(event: DecisionEvent) -> None:
        checks.append(f"{event.action} {event.resource.get('id', '-')}")

    authz = create_authz(policy_engine, grants=Grants(), on_decision=on_decision)

    def principal(request: Request) -> Principal | None:
        found = re.fullmatch(r"Bearer (\S+)", request.headers.get("authorization", ""))
        return USERS.get(found.group(1)) if found else None

    setup_authz(app, authz, principal=principal)
    builder = ApplicationBuilder(app)
    builder.add_resource(
        path="/invoices",
        tags=["invoices"],
        resource_type="invoice",
        view=InvoiceView,
        model=Invoice,
        schema=InvoiceSchema,
    )
    builder.add_resource(
        path="/customers",
        tags=["customers"],
        resource_type="customer",
        view=CustomerView,
        model=Customer,
        schema=CustomerSchema,
    )
    builder.initialize()
    # fastapi-jsonapi keeps the atomic dependencies of the first app of the process.
    atomic_dependency_handlers.clear()
    return app


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture(params=DATABASES)
async def engine(request: pytest.FixtureRequest, tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    async with async_engine_for(request.param, tmp_path) as engine:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        # One row at a time, with no explicit id, so that the ids follow the order and the
        # PostgreSQL sequences stay right for the POST tests.
        async with async_sessionmaker(engine)() as session:
            for name in ("Acme", "Globex", "Closed Co"):
                session.add(Customer(name=name))
                await session.flush()
            for i, n, a, o, p, c in INVOICES:
                invoice = Invoice(number=n, amount=a, owner=o, paid=p, customer_id=c)
                session.add(invoice)
                await session.flush()
                assert invoice.id == i
            await session.commit()
        yield engine


async def _client(app: FastAPI) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers={"accept": JSONAPI, "content-type": JSONAPI},
    )


@pytest.fixture
def checks() -> list[str]:
    return []


@pytest.fixture
async def client(engine: AsyncEngine, checks: list[str]) -> AsyncIterator[httpx.AsyncClient]:
    async with await _client(make_app(engine, COLUMNS, checks)) as http:
        yield http


def as_user(user: str | None) -> dict[str, str]:
    return {"authorization": f"Bearer {user}"} if user else {}


async def numbers(client: httpx.AsyncClient, user: str, **params: str) -> list[str]:
    response = await client.get("/invoices", params=params, headers=as_user(user))
    assert response.status_code == 200, response.text
    return [item["attributes"]["number"] for item in response.json()["data"]]


async def count(engine: AsyncEngine) -> int:
    async with engine.connect() as connection:
        found = await connection.scalar(select(func.count()).select_from(Invoice))
        assert found is not None
        return found


def body(
    attributes: dict[str, Any], customer: str | None = None, id: str | None = None
) -> dict[str, Any]:
    data: dict[str, Any] = {"type": "invoice", "attributes": attributes}
    if id is not None:
        data["id"] = id
    if customer is not None:
        data["relationships"] = {"customer": {"data": {"type": "customer", "id": customer}}}
    return {"data": data}


def not_found(id: int) -> str:
    return f"Resource Invoice `jsonapi_invoices.id = {id}` not found"


async def test_a_list_has_only_the_rows_that_the_principal_can_read(
    client: httpx.AsyncClient, checks: list[str]
) -> None:
    assert await numbers(client, "olga", sort="number") == ["A-1", "A-2", "A-3"]
    assert await numbers(client, "val", sort="number") == ["A-1", "A-2", "A-3", "B-1", "B-2"]
    assert checks == []  # The plan is a SQL filter: no check for each row.

    page = await client.get(
        "/invoices", params={"sort": "-amount", "page[size]": "2"}, headers=as_user("olga")
    )
    document = page.json()
    assert [i["attributes"]["number"] for i in document["data"]] == ["A-3", "A-2"]
    assert document["meta"]["total"] == 3
    assert document["meta"]["totalPages"] == 2
    assert document["links"]["last"].endswith("page%5Bnumber%5D=2&page%5Bsize%5D=2")
    assert await numbers(client, "olga", sort="-amount", **{"page[size]": "2"}) == ["A-3", "A-2"]
    second = {"sort": "-amount", "page[size]": "2", "page[number]": "2"}
    assert await numbers(client, "olga", **second) == ["A-1"]


async def test_filter_sort_include_and_fields_run_inside_the_scope(
    client: httpx.AsyncClient,
) -> None:
    big = json.dumps([{"name": "amount", "op": "ge", "val": 200}])
    response = await client.get(
        "/invoices", params={"filter": big, "sort": "amount"}, headers=as_user("olga")
    )
    assert [i["attributes"]["number"] for i in response.json()["data"]] == ["A-2", "A-3"]
    assert response.json()["meta"]["total"] == 2

    hidden = await client.get(
        "/invoices", params={"filter[number]": "B-1"}, headers=as_user("olga")
    )
    assert hidden.json()["data"] == []
    assert hidden.json()["meta"]["total"] == 0

    included = await client.get(
        "/invoices", params={"include": "customer"}, headers=as_user("olga")
    )
    names = {item["attributes"]["name"] for item in included.json()["included"]}
    assert names == {"Acme", "Globex"}  # Not "Closed Co": only B-2 of zed has it.

    sparse = await client.get(
        "/invoices", params={"fields[invoice]": "number", "sort": "number"}, headers=as_user("olga")
    )
    assert [i["attributes"] for i in sparse.json()["data"]] == [
        {"number": "A-1"},
        {"number": "A-2"},
        {"number": "A-3"},
    ]


async def test_a_row_that_the_principal_cannot_read_is_404(
    client: httpx.AsyncClient, checks: list[str]
) -> None:
    allowed = await client.get("/invoices/1", headers=as_user("olga"))
    assert allowed.status_code == 200
    assert allowed.json()["data"]["attributes"]["number"] == "A-1"
    assert checks == ["read 1"]

    hidden = await client.get("/invoices/3", headers=as_user("olga"))
    missing = await client.get("/invoices/99", headers=as_user("olga"))
    assert hidden.status_code == missing.status_code == 404
    assert checks == ["read 1"]  # The filter hid the row: no check.
    assert hidden.headers["content-type"] == JSONAPI
    assert hidden.json()["errors"][0]["detail"] == not_found(3)
    assert missing.json()["errors"][0]["detail"] == not_found(99)
    # The base query of the host still applies.
    assert (await client.get("/invoices/6", headers=as_user("olga"))).status_code == 404
    assert (await client.get("/invoices/3", headers=as_user("val"))).status_code == 200


async def test_patch_checks_update_on_the_row(client: httpx.AsyncClient, checks: list[str]) -> None:
    changed = await client.patch(
        "/invoices/1", json=body({"amount": 120}, id="1"), headers=as_user("olga")
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["data"]["attributes"]["amount"] == 120
    assert checks == ["update 1"]

    paid = await client.patch(
        "/invoices/2", json=body({"amount": 1}, id="2"), headers=as_user("olga")
    )
    assert paid.status_code == 403
    assert paid.headers["content-type"] == "application/json"
    assert paid.json() == {"error": "forbidden", "reason": "DENY", "policy": "rule:keep-paid"}

    other = await client.patch(
        "/invoices/4", json=body({"amount": 1}, id="4"), headers=as_user("val")
    )
    assert other.status_code == 403
    assert other.json() == {"error": "forbidden", "reason": "NO_MATCH"}

    hidden = await client.patch(
        "/invoices/3", json=body({"amount": 1}, id="3"), headers=as_user("olga")
    )
    assert hidden.status_code == 404

    rows = await client.get("/invoices", params={"sort": "number"}, headers=as_user("ada"))
    assert [i["attributes"]["amount"] for i in rows.json()["data"]] == [120, 250, 400, 300, 50]


async def test_delete_checks_delete_on_the_row(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    assert (await client.delete("/invoices/1", headers=as_user("olga"))).json() == {
        "error": "forbidden",
        "reason": "NO_MATCH",
    }
    assert (await client.delete("/invoices/3", headers=as_user("olga"))).status_code == 404
    paid = await client.delete("/invoices/2", headers=as_user("ada"))
    assert paid.status_code == 403
    assert paid.json()["policy"] == "rule:keep-paid"
    assert await count(engine) == 6

    deleted = await client.delete("/invoices/4", headers=as_user("ada"))
    assert deleted.status_code == 204
    assert await count(engine) == 5


async def test_a_list_delete_checks_each_row(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    some_paid = await client.delete(
        "/invoices", params={"filter[owner]": "olga"}, headers=as_user("ada")
    )
    assert some_paid.status_code == 403
    assert some_paid.json()["policy"] == "rule:keep-paid"
    assert (await client.delete("/invoices", headers=as_user("olga"))).status_code == 403
    assert await count(engine) == 6

    deleted = await client.delete(
        "/invoices", params={"filter[number]": "B-2"}, headers=as_user("ada")
    )
    assert deleted.status_code == 200
    assert await count(engine) == 5


async def test_post_checks_create_on_the_body(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    other_owner = body({"number": "A-4", "amount": 10, "owner": "val"}, customer="1")
    denied = await client.post("/invoices", json=other_owner, headers=as_user("olga"))
    assert denied.status_code == 403
    assert denied.json() == {"error": "forbidden", "reason": "NO_MATCH"}

    closed = body({"number": "A-4", "amount": 10, "owner": "olga"}, customer="3")
    rule = await client.post("/invoices", json=closed, headers=as_user("olga"))
    assert rule.status_code == 403
    assert rule.json() == {"error": "forbidden", "reason": "DENY", "policy": "rule:closed-customer"}
    assert await count(engine) == 6

    own = body({"number": "A-4", "amount": 10, "owner": "olga"}, customer="1")
    created = await client.post(
        "/invoices", json=own, params={"include": "customer"}, headers=as_user("olga")
    )
    assert created.status_code == 201, created.text
    assert created.json()["data"]["attributes"]["number"] == "A-4"
    assert created.json()["included"][0]["attributes"] == {"name": "Acme"}
    no_customer = body({"number": "A-5", "amount": 10, "owner": "olga"})
    response = await client.post("/invoices", json=no_customer, headers=as_user("olga"))
    assert response.status_code == 201
    assert await count(engine) == 8


async def test_post_takes_the_kind_from_the_view(client: httpx.AsyncClient) -> None:
    wrong = body({"number": "A-4", "amount": 10, "owner": "olga"})
    wrong["data"]["type"] = "customer"
    response = await client.post("/invoices", json=wrong, headers=as_user("olga"))
    assert response.status_code == 409
    assert response.json()["errors"][0]["source"] == {"pointer": "/data/type"}


async def test_401_with_no_principal(client: httpx.AsyncClient, engine: AsyncEngine) -> None:
    patch = body({"amount": 1}, id="1")
    post = body({"number": "A-4", "amount": 10, "owner": "olga"})
    for user in (None, "nobody"):
        headers = as_user(user)
        calls = [
            await client.get("/invoices", headers=headers),
            await client.get("/invoices/1", headers=headers),
            await client.patch("/invoices/1", json=patch, headers=headers),
            await client.delete("/invoices/1", headers=headers),
            await client.delete("/invoices", headers=headers),
            await client.post("/invoices", json=post, headers=headers),
        ]
        for response in calls:
            assert response.status_code == 401
            assert response.headers["content-type"] == "application/json"
            assert response.json() == {"error": "unauthenticated"}
    assert await count(engine) == 6


async def test_a_failed_scope_denies(client: httpx.AsyncClient) -> None:
    for path in ("/invoices", "/invoices/1"):
        response = await client.get(path, headers=as_user("broken"))
        assert response.status_code == 403
        assert response.json() == {"error": "forbidden", "reason": "ERROR"}


async def test_an_atomic_operation_has_the_same_checks(
    client: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    def operations(*items: dict[str, Any]) -> dict[str, Any]:
        return {"atomic:operations": list(items)}

    # An atomic update reads the attributes with the POST schema, so it sends each one.
    attributes = {"number": "A-2", "amount": 1, "owner": "olga"}
    update = {"op": "update", "data": {"type": "invoice", "id": "2", "attributes": attributes}}
    response = await client.post("/operations", json=operations(update), headers=as_user("olga"))
    assert response.status_code == 403
    assert response.json()["policy"] == "rule:keep-paid"

    remove = {"op": "remove", "ref": {"type": "invoice", "id": "1"}}
    response = await client.post("/operations", json=operations(remove), headers=as_user("olga"))
    assert response.status_code == 403
    assert await count(engine) == 6


@pytest.mark.parametrize("unsupported", ["no columns", "no plan"])
async def test_a_plan_that_cannot_be_a_filter_checks_each_row(
    engine: AsyncEngine, unsupported: str
) -> None:
    checks: list[str] = []
    if unsupported == "no columns":
        app = make_app(engine, {}, checks)
    else:
        app = make_app(engine, COLUMNS, checks, no_plan=True)
    async with await _client(app) as client:
        assert await numbers(client, "olga", sort="number") == ["A-1", "A-2", "A-3"]
        # Each row of the base query of the host: A-0 is not in it.
        assert checks == ["read 1", "read 2", "read 3", "read 4", "read 5"]
        checks.clear()
        assert (await client.get("/invoices/3", headers=as_user("olga"))).status_code == 404
        assert checks == ["read 3"]
        assert await numbers(client, "val", sort="number") == ["A-1", "A-2", "A-3", "B-1", "B-2"]
        page = await client.get(
            "/invoices",
            params={"sort": "-amount", "page[size]": "2", "include": "customer"},
            headers=as_user("olga"),
        )
        assert [i["attributes"]["number"] for i in page.json()["data"]] == ["A-3", "A-2"]
        assert page.json()["meta"]["total"] == 3
        big = json.dumps([{"name": "amount", "op": "ge", "val": 200}])
        assert await numbers(client, "olga", filter=big, sort="amount") == ["A-2", "A-3"]

        assert (await client.get("/invoices/1", headers=as_user("olga"))).status_code == 200
        hidden = await client.get("/invoices/3", headers=as_user("olga"))
        assert hidden.status_code == 404
        assert hidden.json()["errors"][0]["detail"] == not_found(3)
        assert (await client.get("/invoices/6", headers=as_user("olga"))).status_code == 404

        patch = await client.patch(
            "/invoices/2", json=body({"amount": 1}, id="2"), headers=as_user("olga")
        )
        assert patch.status_code == 403
        assert patch.json()["policy"] == "rule:keep-paid"
        hidden_patch = await client.patch(
            "/invoices/3", json=body({"amount": 1}, id="3"), headers=as_user("olga")
        )
        assert hidden_patch.status_code == 404
        assert (await client.delete("/invoices/3", headers=as_user("olga"))).status_code == 404
        assert (await client.delete("/invoices/1", headers=as_user("olga"))).status_code == 403
        changed = await client.patch(
            "/invoices/1", json=body({"amount": 120}, id="1"), headers=as_user("olga")
        )
        assert changed.status_code == 200


def test_the_data_layer_must_check_the_rows() -> None:
    with pytest.raises(TypeError, match="AuthzDataLayer"):

        class Unchecked(AuthzView):
            data_layer_cls = View.data_layer_cls  # type: ignore[assignment]
