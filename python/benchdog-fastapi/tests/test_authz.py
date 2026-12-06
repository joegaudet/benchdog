from collections.abc import Iterator
from pathlib import Path
from typing import Annotated, Any

import pytest
from benchdog_authz import (
    Decision,
    Principal,
    QueryPlan,
    Resource,
    create_authz,
    memory_engine,
)
from benchdog_authz.host_contract import AUTHZ_HOST_POLICY, authz_host_fixture
from contract_app import make_app
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from sqlalchemy import String, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from benchdog_fastapi import principal, require_can, scope, setup_authz
from benchdog_fastapi.query import model_resource, sql_filter

client = TestClient(make_app())


def call(method: str, path: str, user: str | None = None) -> tuple[int, Any]:
    headers = {"authorization": f"Bearer {user}"} if user else {}
    response = client.request(method, path, headers=headers)
    return response.status_code, response.json()


def test_401_with_no_principal() -> None:
    assert call("GET", "/me") == (401, {"error": "unauthenticated"})
    assert call("GET", "/invoices/i1")[0] == 401
    assert call("GET", "/invoices/i1", "nobody")[0] == 401
    assert call("GET", "/invoices")[0] == 401


def test_the_principal_on_the_request() -> None:
    assert call("GET", "/me", "val") == (200, {"id": "val"})


def test_a_role_and_a_rule_allow() -> None:
    assert call("GET", "/invoices/i3", "val") == (200, {"id": "i3", "by": "val"})
    assert call("GET", "/invoices/i2", "olga") == (200, {"id": "i2", "by": "olga"})


def test_403_with_the_reason_and_the_rule() -> None:
    assert call("GET", "/invoices/i3", "olga") == (
        403,
        {"error": "forbidden", "reason": "NO_MATCH"},
    )
    assert call("POST", "/invoices/i1/approve", "amy") == (
        403,
        {"error": "forbidden", "reason": "DENY", "policy": "rule:mfa-for-approve"},
    )
    assert call("POST", "/invoices/i1/approve", "mia") == (200, {"id": "i1", "by": "mia"})


def test_a_failed_check_denies() -> None:
    assert call("GET", "/invoices/i1", "broken") == (
        403,
        {"error": "forbidden", "reason": "ERROR"},
    )


def test_scope() -> None:
    assert call("GET", "/invoices", "val") == (200, {"ids": ["i1", "i2", "i3"]})
    assert call("GET", "/invoices", "olga") == (200, {"ids": ["i2"]})


VAL: Principal = {"id": "val", "kind": "user", "roles": ["viewer"], "attributes": {}}


def test_an_async_principal_an_async_resource_and_the_decision() -> None:
    app = FastAPI()

    async def who(request: Request) -> Principal | None:
        return VAL if request.headers.get("authorization") else None

    async def invoice(id: str) -> Resource:
        return {"kind": "invoice", "id": id, "attributes": {}}

    setup_authz(
        app,
        create_authz(memory_engine(AUTHZ_HOST_POLICY)),
        principal=who,
        context=lambda request: {"path": request.url.path},
    )

    @app.get("/invoices/{id}")
    def show(
        decision: Annotated[Any, Depends(require_can("read", invoice))],
        p: Annotated[Principal | None, Depends(principal)],
    ) -> dict[str, Any]:
        return {"decision": decision, "by": p["id"] if p else None}

    test = TestClient(app)
    response = test.get("/invoices/i1", headers={"authorization": "yes"})
    assert response.json() == {
        "decision": {"allow": True, "reason": "ALLOW", "policy": "role:viewer"},
        "by": "val",
    }
    assert test.get("/invoices/i1").status_code == 401


def test_a_dependency_with_no_setup_raises() -> None:
    app = FastAPI()

    @app.get("/me")
    def me(p: Annotated[Principal | None, Depends(principal)]) -> dict[str, str]:
        return {}

    with pytest.raises(RuntimeError, match="setup_authz"):
        TestClient(app).get("/me")


class Base(DeclarativeBase):
    pass


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    tenant: Mapped[str | None] = mapped_column(String(20))
    owner_id: Mapped[str | None] = mapped_column(String(20))

    def authz_resource(self) -> Resource:
        return {"kind": "invoice", "id": self.id, "attributes": {"ownerId": self.owner_id}}


def test_sqlalchemy_rows_behind_the_dependencies(tmp_path: Path) -> None:
    f = authz_host_fixture()
    engine = create_engine(f"sqlite:///{tmp_path / 'rows.sqlite3'}")
    Base.metadata.create_all(engine)
    with Session(engine) as setup:
        setup.add_all(
            [Invoice(id="i1", owner_id="val"), Invoice(id="i2", owner_id="olga"), Invoice(id="i3")]
        )
        setup.commit()
    app = FastAPI()
    setup_authz(app, f.authz, principal=lambda request: f.principal(request.headers.get("auth")))

    def session() -> Iterator[Session]:
        with Session(engine) as found:
            yield found

    Db = Annotated[Session, Depends(session)]

    def invoice_row(id: str, db: Db) -> Invoice:
        row = db.get(Invoice, id)
        if row is None:
            raise HTTPException(404)
        return row

    Row = Annotated[Invoice, Depends(invoice_row)]

    def invoice(row: Row) -> Resource:
        return model_resource("invoice", row)

    @app.get("/invoices")
    def index(plan: Annotated[QueryPlan, Depends(scope("read", "invoice"))], db: Db) -> Any:
        columns = {
            "resource.id": Invoice.id,
            "resource.tenant": Invoice.tenant,
            "resource.attributes.ownerId": Invoice.owner_id,
        }
        query = select(Invoice).where(sql_filter(plan, columns)).order_by(Invoice.id)
        return [row.id for row in db.scalars(query)]

    @app.get("/invoices/{id}")
    def show(row: Row, _: Annotated[Decision, Depends(require_can("read", invoice))]) -> Any:
        return {"id": row.id, "owner": row.owner_id}

    test = TestClient(app)

    def get(path: str, user: str | None = None) -> tuple[int, Any]:
        response = test.get(path, headers={"auth": f"Bearer {user}"} if user else {})
        return response.status_code, response.json()

    assert get("/invoices", "val") == (200, ["i1", "i2", "i3"])
    assert get("/invoices", "olga") == (200, ["i2"])
    assert get("/invoices") == (401, {"error": "unauthenticated"})
    assert get("/invoices/i2", "olga") == (200, {"id": "i2", "owner": "olga"})
    assert get("/invoices/i3", "olga") == (403, {"error": "forbidden", "reason": "NO_MATCH"})
    assert get("/invoices/i9", "olga") == (404, {"detail": "Not Found"})
