"""Enable btree_gist extension for exclusion constraints

Revision ID: 0001_enable_btree_gist
Revises:
Create Date: 2026-12-03 18:00:00+00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0001_enable_btree_gist"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")


def downgrade() -> None:
    op.execute("DROP EXTENSION IF EXISTS btree_gist")
