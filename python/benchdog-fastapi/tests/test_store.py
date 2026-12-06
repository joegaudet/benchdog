import shutil
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from benchdog.store_contract import STORE_CONTRACT, StoreCase
from databases import DATABASES, engine_for
from sqlalchemy import Engine, inspect

from benchdog_fastapi import migrations
from benchdog_fastapi.models import metadata
from benchdog_fastapi.store import SQLAlchemyApprovalStore, SQLAlchemyStore


@pytest.fixture(params=DATABASES)
def engine(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[Engine]:
    yield from engine_for(request.param, tmp_path)


@pytest.fixture
def tables(engine: Engine) -> Engine:
    metadata.create_all(engine)
    return engine


@pytest.mark.parametrize("case", STORE_CONTRACT, ids=lambda case: case.__name__)
def test_sqlalchemy_store(case: StoreCase, tables: Engine) -> None:
    case(SQLAlchemyStore(tables))


def test_an_approval_is_decided_once(tables: Engine) -> None:
    approvals = SQLAlchemyApprovalStore(tables)
    approval = {
        "id": "a1",
        "environment": "production",
        "state": "pending",
        "requestedBy": "eve",
        "requestedAt": "2026-12-01T00:00:00.000Z",
        "reason": "ship",
        "decidedBy": None,
        "change": {"kind": "deleteFlag", "key": "a"},
    }
    approvals.create(approval)
    assert approvals.list("production", "pending") == [approval]

    decision = {"state": "approved", "decidedBy": "amy", "decisionReason": "ok"}
    assert approvals.decide("production", "a1", decision) == {**approval, **decision}
    assert approvals.decide("production", "a1", decision) is None
    approvals.set_state("production", "a1", "applied")
    assert approvals.get("production", "a1") == {**approval, **decision, "state": "applied"}
    assert approvals.list("production", "pending") == []
    assert approvals.list("production") == [{**approval, **decision, "state": "applied"}]
    assert approvals.get("development", "a1") is None
    assert approvals.decide("production", "nope", decision) is None


def alembic(engine: Engine, tmp_path: Path, command: str) -> None:
    """Runs the Alembic script of the package, as an app does after it copies the script."""
    from alembic import command as commands
    from alembic.config import Config

    versions = tmp_path / "alembic" / "versions"
    versions.mkdir(parents=True, exist_ok=True)
    shutil.copy(Path(migrations.__file__).parent / "alembic_benchdog_tables.py", versions)
    (tmp_path / "alembic" / "env.py").write_text(
        "from alembic import context\n"
        "with context.config.attributes['connection'] as connection:\n"
        "    context.configure(connection=connection)\n"
        "    with context.begin_transaction():\n"
        "        context.run_migrations()\n"
    )
    config = Config()
    config.set_main_option("script_location", str(tmp_path / "alembic"))
    with engine.connect() as connection:
        config.attributes["connection"] = connection
        if command == "upgrade":
            commands.upgrade(config, "head")
        else:
            commands.downgrade(config, "base")
        connection.commit()


def test_the_alembic_script_makes_the_tables_of_the_metadata(
    engine: Engine, tmp_path: Path
) -> None:
    alembic(engine, tmp_path, "upgrade")
    with engine.connect() as connection:
        context = MigrationContext.configure(connection)
        diff: list[Any] = compare_metadata(context, metadata)
    assert diff == []
    SQLAlchemyStore(engine).write("e", {"kind": "putFlag", "flag": {"key": "a"}}, WHO)
    assert SQLAlchemyStore(engine).load("e")["flags"] == {"a": {"key": "a"}}

    alembic(engine, tmp_path, "downgrade")
    assert set(inspect(engine).get_table_names()) == {"alembic_version"}


WHO = {"actor": {"id": "alice"}, "source": "api", "reason": "test"}
