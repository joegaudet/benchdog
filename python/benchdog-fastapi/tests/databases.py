"""The databases of the store and filter tests: SQLite in a file, and PostgreSQL when
``BENCHDOG_TEST_POSTGRES_URL`` is set (as for ``pnpm test:databases``)."""

import os
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import Engine, create_engine, make_url, text

POSTGRES_URL = os.environ.get("BENCHDOG_TEST_POSTGRES_URL")

DATABASES = [
    "sqlite",
    pytest.param(
        "postgresql",
        marks=pytest.mark.skipif(not POSTGRES_URL, reason="BENCHDOG_TEST_POSTGRES_URL is not set"),
    ),
]
"""The ``database`` parameter of a test."""


def sqlite_engine(tmp_path: Path) -> Engine:
    """A SQLite file, so that the threads of the concurrent store case share one database."""
    return create_engine(f"sqlite:///{tmp_path / 'test.sqlite3'}")


def engine_for(database: str, tmp_path: Path) -> Iterator[Engine]:
    """An engine with an empty database. On PostgreSQL, each test has a schema of its own, so
    the tables do not meet the tables of the other test runs."""
    if database == "sqlite":
        engine = sqlite_engine(tmp_path)
        yield engine
        engine.dispose()
        return
    assert POSTGRES_URL
    url = make_url(POSTGRES_URL).set(drivername="postgresql+psycopg")
    schema = f"benchdog_fastapi_{uuid.uuid4().hex[:12]}"
    admin = create_engine(url)
    with admin.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"})
    try:
        yield engine
    finally:
        engine.dispose()
        with admin.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()
