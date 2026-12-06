import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from benchdog_authz import QueryPlan, Resource, UnsupportedPlanError, plan
from benchdog_authz.filter_contract import FILTER_COLUMNS, FilterCase, null_filter_cases
from databases import DATABASES, engine_for
from sqlalchemy import (
    Boolean,
    Column,
    Engine,
    Integer,
    MetaData,
    String,
    Table,
    insert,
    select,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from benchdog_fastapi.query import SQLAlchemyBuilder, model_resource, sql_filter

SPEC = Path(__file__).resolve().parents[3] / "spec"
PLAN = json.loads((SPEC / "vectors" / "authz" / "plan.json").read_text())

# The columns of the filter cases and of the plan vectors.
rows = Table(
    "authz_rows",
    MetaData(),
    Column("id", String(20), primary_key=True),
    Column("tenant", String(20)),
    Column("ownerId", String(20)),
    Column("amount", Integer),
    Column("team", String(20)),
    Column("archived", Boolean),
    Column("visibility", String(20)),
)
COLUMNS = {ref: rows.c[name] for ref, name in FILTER_COLUMNS.items()}


def plan_cases() -> list[FilterCase]:
    return [
        FilterCase(
            f"plan.json: {c['name']}",
            plan(PLAN["policy"], c["principal"], c["action"], c["kind"], c["context"]),
            c["resources"],
            c["expect"]["matches"],
        )
        for c in PLAN["cases"]
    ]


CASES = [*plan_cases(), *null_filter_cases()]


@pytest.fixture(params=DATABASES)
def engine(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[Engine]:
    for engine in engine_for(request.param, tmp_path):
        assert rows.metadata is not None
        rows.metadata.create_all(engine)
        yield engine


def save(engine: Engine, resources: list[Resource]) -> None:
    with engine.begin() as connection:
        connection.execute(
            insert(rows),
            [
                {
                    "id": r["id"],
                    "tenant": r.get("tenant"),
                    "ownerId": None,
                    "amount": None,
                    "team": None,
                    "archived": None,
                    "visibility": None,
                    **r["attributes"],
                }
                for r in resources
            ],
        )


def ids(engine: Engine, where: Any) -> list[str]:
    with engine.connect() as connection:
        return list(connection.scalars(select(rows.c.id).where(where).order_by(rows.c.id)))


def test_the_cases_are_the_16_plan_vectors_and_the_14_null_cases() -> None:
    assert (len(plan_cases()), len(null_filter_cases())) == (16, 14)


@pytest.mark.parametrize("case", CASES, ids=[c.name for c in CASES])
def test_sql_filter(case: FilterCase, engine: Engine) -> None:
    save(engine, case.resources)
    assert ids(engine, sql_filter(case.plan, COLUMNS)) == sorted(case.matches)


def test_sql_filter_with_a_function_of_columns(engine: Engine) -> None:
    save(engine, [{"kind": "item", "id": "a", "attributes": {"ownerId": "u1"}}])
    by_owner: QueryPlan = {"condition": {"eq": [{"ref": "resource.attributes.ownerId"}, "u1"]}}
    assert ids(engine, sql_filter(by_owner, COLUMNS.get)) == ["a"]


def test_always_and_never_in_a_combination(engine: Engine) -> None:
    save(
        engine,
        [
            {"kind": "item", "id": "a", "attributes": {}},
            {"kind": "item", "id": "b", "attributes": {}},
        ],
    )
    b = SQLAlchemyBuilder({"id": rows.c.id})
    assert ids(engine, b.or_([b.never(), b.compare("id", "eq", "a")])) == ["a"]
    assert ids(engine, b.and_([b.always(), b.compare("id", "ne", "a")])) == ["b"]
    assert ids(engine, b.or_([b.always(), b.never()])) == ["a", "b"]
    assert ids(engine, b.and_([b.never(), b.always()])) == []


def test_sql_filter_raises_for_a_plan_that_is_not_a_filter() -> None:
    with pytest.raises(UnsupportedPlanError):
        sql_filter({"condition": {"eq": [{"ref": "resource.attributes.x"}, 1]}}, COLUMNS)
    with pytest.raises(UnsupportedPlanError):
        sql_filter(
            {"condition": {"eq": [{"ref": "resource.id"}, {"ref": "resource.tenant"}]}},
            COLUMNS,
        )
    with pytest.raises(UnsupportedPlanError):
        SQLAlchemyBuilder({}).compare("id", "eq", "a")


class Base(DeclarativeBase):
    pass


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[str | None] = mapped_column(String(20))


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(20), primary_key=True)

    def authz_resource(self) -> Resource:
        return {"kind": "report", "id": self.id, "attributes": {"public": True}}


def test_sql_filter_on_a_select_of_mapped_rows(engine: Engine) -> None:
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        session.add_all([Invoice(id=1, owner_id="olga"), Invoice(id=2, owner_id="zed")])
        session.commit()
        olga: QueryPlan = {"condition": {"eq": [{"ref": "resource.attributes.ownerId"}, "olga"]}}
        columns = {"resource.id": Invoice.id, "resource.attributes.ownerId": Invoice.owner_id}
        query = select(Invoice).where(sql_filter(olga, columns)).order_by(Invoice.id)
        assert [i.id for i in session.scalars(query)] == [1]
        # The columns of the select itself, for a data layer that has only the statement.
        query = select(Invoice).order_by(Invoice.id)
        selected = {"resource.attributes.ownerId": query.selected_columns["owner_id"]}
        assert [i.id for i in session.scalars(query.where(sql_filter(olga, selected)))] == [1]
        assert [i.id for i in session.scalars(query.where(sql_filter("always", {})))] == [1, 2]
        assert [i.id for i in session.scalars(query.where(sql_filter("never", {})))] == []


def test_model_resource() -> None:
    assert model_resource("invoice", None) == {"kind": "invoice", "attributes": {}}
    assert model_resource("invoice", Invoice(id=7)) == {
        "kind": "invoice",
        "id": "7",
        "attributes": {},
    }
    assert model_resource("x", Report(id="r1")) == {
        "kind": "report",
        "id": "r1",
        "attributes": {"public": True},
    }
    with pytest.raises(ValueError, match="primary key"):
        model_resource("invoice", Invoice())
