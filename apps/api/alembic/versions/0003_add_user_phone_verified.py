"""Add phone_verified column to users

Revision ID: 0003_add_user_phone_verified
Revises: 0002_initial_domain_schema
Create Date: 2026-12-07 13:05:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_add_user_phone_verified"
down_revision: str | None = "0002_initial_domain_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "phone_verified",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "phone_verified")
