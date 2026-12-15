"""Add order status values, space qr_version, and table_session expires_at

Revision ID: 0004_order_qr_rotation
Revises: 0003_add_user_phone_verified
Create Date: 2026-12-07 13:30:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_order_qr_rotation"
down_revision: str | None = "0003_add_user_phone_verified"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'new'")
        op.execute("ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'accepted'")
        op.execute("ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'cooking'")

    op.add_column(
        "spaces",
        sa.Column("qr_version", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "table_sessions",
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("table_sessions", "expires_at")
    op.drop_column("spaces", "qr_version")
