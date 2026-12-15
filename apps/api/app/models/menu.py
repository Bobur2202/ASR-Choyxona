from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TimestampMixin
from app.models.enums import MenuUnit
from app.models.types import pg_enum

if TYPE_CHECKING:
    from app.models.order import OrderItem


class Category(TimestampMixin, Base):
    """Menu category."""

    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name_uz: Mapped[str] = mapped_column(String(160), nullable=False)
    name_ru: Mapped[str | None] = mapped_column(String(160), nullable=True)
    name_en: Mapped[str | None] = mapped_column(String(160), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    items: Mapped[list["MenuItem"]] = relationship(
        back_populates="category",
        cascade="all, delete-orphan",
        order_by="MenuItem.sort_order",
    )


class MenuItem(TimestampMixin, Base):
    """Dish or drink item in the menu."""

    __tablename__ = "menu_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    category_id: Mapped[int] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    code: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    name_uz: Mapped[str] = mapped_column(String(200), nullable=False)
    name_ru: Mapped[str | None] = mapped_column(String(200), nullable=True)
    name_en: Mapped[str | None] = mapped_column(String(200), nullable=True)

    unit: Mapped[MenuUnit] = mapped_column(
        pg_enum(MenuUnit, "menu_unit_enum"),
        nullable=False,
        default=MenuUnit.PORTION,
    )
    unit_label: Mapped[str | None] = mapped_column(String(32), nullable=True)
    price_tiyin: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    price_on_request: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_preorder: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    in_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_popular: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    needs_review: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    needs_review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    category: Mapped["Category"] = relationship(back_populates="items")
    variants: Mapped[list["MenuItemVariant"]] = relationship(
        back_populates="item",
        cascade="all, delete-orphan",
        order_by="MenuItemVariant.sort_order",
    )
    order_items: Mapped[list["OrderItem"]] = relationship(back_populates="item")


class MenuItemVariant(TimestampMixin, Base):
    """Portion or bottle-size variant for a menu item."""

    __tablename__ = "menu_item_variants"
    __table_args__ = (
        UniqueConstraint("item_id", "label", name="uq_menu_item_variants_item_label"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item_id: Mapped[int] = mapped_column(
        ForeignKey("menu_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    label: Mapped[str] = mapped_column(String(64), nullable=False)
    price_tiyin: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    item: Mapped["MenuItem"] = relationship(back_populates="variants")
