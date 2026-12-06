"""Make the tables of the Benchdog store: the flags, the segments, the audit entries and the
approval requests (``benchdog_fastapi.models``).

Copy this file into the ``versions`` folder of your Alembic project. Then set
``down_revision`` to the current head of your project (``alembic heads``).

Revision ID: benchdog_0001
Revises:
"""

import sqlalchemy as sa
from alembic import op

revision = "benchdog_0001"
down_revision: str | None = None
branch_labels: str | None = None
depends_on: str | None = None

# SQLite numbers a primary key by itself only when its type is INTEGER.
ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.create_table(
        "benchdog_flags",
        sa.Column("id", ID, primary_key=True),
        sa.Column("environment", sa.String(191), nullable=False),
        sa.Column("key", sa.String(191), nullable=False),
        sa.Column("data", sa.Text(), nullable=False),
        sa.UniqueConstraint("environment", "key", name="benchdog_flag_key"),
    )
    op.create_table(
        "benchdog_segments",
        sa.Column("id", ID, primary_key=True),
        sa.Column("environment", sa.String(191), nullable=False),
        sa.Column("name", sa.String(191), nullable=False),
        sa.Column("data", sa.Text(), nullable=False),
        sa.UniqueConstraint("environment", "name", name="benchdog_segment_name"),
    )
    op.create_table(
        "benchdog_audit_entries",
        sa.Column("id", ID, primary_key=True),
        sa.Column("environment", sa.String(191), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("data", sa.Text(), nullable=False),
        sa.CheckConstraint("seq >= 0", name="benchdog_audit_entries_seq_check"),
        sa.UniqueConstraint("environment", "seq", name="benchdog_audit_seq"),
    )
    op.create_table(
        "benchdog_approvals",
        sa.Column("id", ID, primary_key=True),
        sa.Column("environment", sa.String(191), nullable=False),
        sa.Column("uid", sa.String(64), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("requested_at", sa.String(32), nullable=False),
        sa.Column("data", sa.Text(), nullable=False),
        sa.UniqueConstraint("environment", "uid", name="benchdog_approval_uid"),
    )


def downgrade() -> None:
    op.drop_table("benchdog_approvals")
    op.drop_table("benchdog_audit_entries")
    op.drop_table("benchdog_segments")
    op.drop_table("benchdog_flags")
