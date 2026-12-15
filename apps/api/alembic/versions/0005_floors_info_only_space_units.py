"""Add space.floor, booking_mode info_only, floor_plans, and space_units tables

Revision ID: 0005_floors_info_only_units
Revises: 0004_order_qr_rotation
Create Date: 2026-12-08 00:38:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_floors_info_only_units"
down_revision: str | None = "0004_order_qr_rotation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE booking_mode_enum ADD VALUE IF NOT EXISTS 'info_only'")

    op.add_column(
        "spaces",
        sa.Column("floor", sa.SmallInteger(), nullable=True),
    )

    op.create_table(
        "floor_plans",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("floor", sa.SmallInteger(), nullable=False),
        sa.Column("title_uz", sa.String(length=160), nullable=False),
        sa.Column("title_ru", sa.String(length=160), nullable=True),
        sa.Column("title_en", sa.String(length=160), nullable=True),
        sa.Column("background_url", sa.String(length=512), nullable=True),
        sa.Column(
            "svg_viewbox",
            sa.String(length=64),
            nullable=False,
            server_default="0 0 1200 800",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_floor_plans")),
        sa.UniqueConstraint("floor", name="uq_floor_plans_floor"),
    )

    op.create_table(
        "space_units",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("space_id", sa.Integer(), nullable=False),
        sa.Column("label", sa.String(length=64), nullable=False),
        sa.Column("seats", sa.Integer(), nullable=False),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["space_id"],
            ["spaces.id"],
            name=op.f("fk_space_units_space_id_spaces"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_space_units")),
        sa.UniqueConstraint("space_id", "label", name="uq_space_units_space_label"),
    )
    op.create_index(op.f("ix_space_units_space_id"), "space_units", ["space_id"], unique=False)

    op.execute(
        "UPDATE spaces SET booking_mode = 'info_only', pool_units = NULL, unit_seats = NULL "
        "WHERE code = 'main-hall'"
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_space_units_space_id"), table_name="space_units")
    op.drop_table("space_units")
    op.drop_table("floor_plans")
    op.drop_column("spaces", "floor")
