"""The databases of the store and filter tests: SQLite in a file, and PostgreSQL when
``BENCHDOG_TEST_POSTGRES_URL`` is set (as for ``pnpm test:databases``)."""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import URL, Engine, create_engine, make_url, text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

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
    with postgres_schema() as (url, connect_args):
        engine = create_engine(url, connect_args=connect_args)
        try:
            yield engine
        finally:
            engine.dispose()


@asynccontextmanager
async def async_engine_for(database: str, tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """An async engine with an empty database: aiosqlite, or psycopg on PostgreSQL."""
    if database == "sqlite":
        sqlite = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'test.sqlite3'}")
        try:
            yield sqlite
        finally:
            await sqlite.dispose()
        return
    with postgres_schema() as (url, connect_args):
        engine = create_async_engine(url, connect_args=connect_args)
        try:
            yield engine
        finally:
            await engine.dispose()


@contextmanager
def postgres_schema() -> Iterator[tuple[URL, dict[str, Any]]]:
    """A new schema on ``BENCHDOG_TEST_POSTGRES_URL``: the URL (psycopg) and the connect
    arguments that make the schema the search path. The schema is dropped at the end."""
    assert POSTGRES_URL
    url = make_url(POSTGRES_URL).set(drivername="postgresql+psycopg")
    schema = f"benchdog_fastapi_{uuid.uuid4().hex[:12]}"
    admin = create_engine(url)
    with admin.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    try:
        yield url, {"options": f"-csearch_path={schema}"}
    finally:
        with admin.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()
