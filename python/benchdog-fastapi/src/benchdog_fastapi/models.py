"""The tables of the SQLAlchemy store. Install ``benchdog-fastapi[sqlalchemy]``.

The tables are the same as the tables of ``benchdog-django`` and the Prisma models of
``packages/prisma``, plus the approval requests. ``data`` holds JSON text.

The tables are on ``metadata``. Make them with ``metadata.create_all(engine)``, or add
``metadata`` to the target metadata of Alembic. ``benchdog_fastapi/migrations`` has an Alembic
script that makes them.
"""

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    Integer,
    MetaData,
    String,
    Table,
    Text,
    UniqueConstraint,
)

metadata = MetaData()
"""The metadata of the Benchdog tables."""

# SQLite numbers a primary key by itself only when its type is INTEGER.
_ID = BigInteger().with_variant(Integer(), "sqlite")

flags_table = Table(
    "benchdog_flags",
    metadata,
    Column("id", _ID, primary_key=True),
    Column("environment", String(191), nullable=False),
    Column("key", String(191), nullable=False),
    Column("data", Text, nullable=False),
    UniqueConstraint("environment", "key", name="benchdog_flag_key"),
)

segments_table = Table(
    "benchdog_segments",
    metadata,
    Column("id", _ID, primary_key=True),
    Column("environment", String(191), nullable=False),
    Column("name", String(191), nullable=False),
    Column("data", Text, nullable=False),
    UniqueConstraint("environment", "name", name="benchdog_segment_name"),
)

audit_entries_table = Table(
    "benchdog_audit_entries",
    metadata,
    Column("id", _ID, primary_key=True),
    Column("environment", String(191), nullable=False),
    Column("seq", Integer, nullable=False),
    Column("data", Text, nullable=False),
    CheckConstraint("seq >= 0", name="benchdog_audit_entries_seq_check"),
    # Two writers cannot take the same seq: the second one gets an IntegrityError.
    UniqueConstraint("environment", "seq", name="benchdog_audit_seq"),
)

approvals_table = Table(
    "benchdog_approvals",
    metadata,
    Column("id", _ID, primary_key=True),
    Column("environment", String(191), nullable=False),
    Column("uid", String(64), nullable=False),
    Column("state", String(16), nullable=False),
    Column("requested_at", String(32), nullable=False),
    Column("data", Text, nullable=False),
    UniqueConstraint("environment", "uid", name="benchdog_approval_uid"),
)
