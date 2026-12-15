import asyncio
import json
import re
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from typing import Any

from app.core.database import async_session_factory
from app.core.logging import configure_logging, get_logger
from app.models.enums import BookingMode, MenuUnit, ParkingType, SpaceType
from app.models.menu import Category, MenuItem, MenuItemVariant
from app.models.space import Space
from app.models.venue import ParkingArea, VenueSettings
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

logger = get_logger(__name__)
DEFAULT_SEED_PATH = Path(__file__).resolve().parent / "asr_seed.json"


@dataclass
class SeedReport:
    """Summary emitted at the end of a seed import run."""

    parking_count: int = 0
    spaces_total: int = 0
    spaces_active: int = 0
    spaces_details_pending: list[str] = field(default_factory=list)
    categories_count: int = 0
    menu_items_count: int = 0
    menu_items_with_variants: int = 0
    needs_review_items: list[tuple[str, str | None]] = field(default_factory=list)
    price_on_request_items: list[str] = field(default_factory=list)


def _uzs_to_tiyin(amount_uzs: int | None) -> int | None:
    if amount_uzs is None:
        return None
    return int(amount_uzs) * 100


def _slugify(text_value: str) -> str:
    normalized = text_value.lower().replace("'", "").replace("’", "")
    slug = re.sub(r"[^a-z0-9]+", "-", normalized).strip("-")
    return slug or "item"


def _parse_menu_unit(raw_unit: str) -> tuple[MenuUnit, str | None]:
    normalized = raw_unit.strip().lower()
    direct_map = {
        "portion": MenuUnit.PORTION,
        "kg": MenuUnit.KG,
        "piece": MenuUnit.PIECE,
        "bottle": MenuUnit.BOTTLE,
    }
    if normalized in direct_map:
        return direct_map[normalized], None
    if normalized.endswith("kg"):
        return MenuUnit.KG, raw_unit
    return MenuUnit.PORTION, raw_unit


def _parse_booking_mode(raw_mode: str | None, space_type: SpaceType) -> BookingMode:
    if raw_mode == "info_only" or space_type == SpaceType.MAIN_HALL:
        return BookingMode.INFO_ONLY
    if raw_mode == "event_request" or space_type == SpaceType.BANQUET:
        return BookingMode.EVENT_REQUEST
    if raw_mode in ("table", "pool") or space_type == SpaceType.SORI_HALL:
        return BookingMode.POOL
    if raw_mode == "exclusive":
        return BookingMode.EXCLUSIVE
    return BookingMode.EXCLUSIVE


def load_seed_payload(seed_path: Path = DEFAULT_SEED_PATH) -> dict[str, Any]:
    """Read and parse seed JSON file, preserving null values as None."""
    with seed_path.open("r", encoding="utf-8") as file:
        data: dict[str, Any] = json.load(file)
    return data


async def upsert_venue_settings(session: AsyncSession, payload: dict[str, Any]) -> VenueSettings:
    """Idempotently insert or update the single venue_settings row."""
    raw = payload["venue_settings"]
    coords = raw.get("coordinates") or {}
    lat = Decimal(str(coords["lat"])) if coords.get("lat") is not None else None
    lng = Decimal(str(coords["lng"])) if coords.get("lng") is not None else None

    fields: dict[str, Any] = {
        "name": raw["name"],
        "slogan_uz": raw.get("slogan_uz"),
        "timezone": raw["timezone"],
        "work_start": raw["work_start"],
        "work_end": raw["work_end"],
        "work_days": raw.get("work_days", "daily"),
        "currency": raw.get("currency", "UZS"),
        "phones": raw.get("phones") or [],
        "instagram": raw.get("instagram"),
        "telegram": raw.get("telegram") or [],
        "lat": lat,
        "lng": lng,
        "languages": raw.get("languages") or ["uz", "ru"],
        "deposit_required": bool(raw.get("deposit_required", False)),
        "deposit_percent": int(raw.get("deposit_percent", 0)),
        "cancellation_policy": raw.get("cancellation_policy"),
        "buffer_minutes": raw.get("buffer_minutes"),
        "payment_methods": raw.get("payment_methods") or [],
        "staff_count": raw.get("staff_count"),
    }

    result = await session.execute(select(VenueSettings).where(VenueSettings.id == 1))
    existing = result.scalar_one_or_none()
    if existing is None:
        venue = VenueSettings(id=1, **fields)
        session.add(venue)
        await session.flush()
        return venue

    for key, value in fields.items():
        setattr(existing, key, value)
    await session.flush()
    return existing


async def upsert_parking_areas(session: AsyncSession, payload: dict[str, Any]) -> int:
    """Idempotently upsert parking_areas."""
    items: list[dict[str, Any]] = payload.get("parking", [])
    for raw in items:
        parking_type = ParkingType(raw["type"])
        location_uz = str(raw["location_uz"])
        stmt = select(ParkingArea).where(
            ParkingArea.type == parking_type,
            ParkingArea.location_uz == location_uz,
        )
        existing = (await session.execute(stmt)).scalar_one_or_none()
        price_tiyin = _uzs_to_tiyin(raw.get("price_per_hour_uzs")) or 0

        if existing is None:
            session.add(
                ParkingArea(
                    type=parking_type,
                    capacity=int(raw["capacity"]),
                    price_per_hour_tiyin=price_tiyin,
                    location_uz=location_uz,
                    location_ru=raw.get("location_ru"),
                    location_en=raw.get("location_en"),
                )
            )
        else:
            existing.capacity = int(raw["capacity"])
            existing.price_per_hour_tiyin = price_tiyin
            existing.location_ru = raw.get("location_ru")
            existing.location_en = raw.get("location_en")
    await session.flush()
    return len(items)


async def upsert_spaces(
    session: AsyncSession,
    payload: dict[str, Any],
    report: SeedReport,
) -> None:
    """Idempotently upsert rooms and halls into spaces without overwriting manual is_active."""
    raw_spaces: list[dict[str, Any]] = [
        *payload.get("rooms", []),
        *payload.get("halls", []),
    ]
    for idx, raw in enumerate(raw_spaces, start=1):
        code = str(raw["code"])
        space_type = SpaceType(raw["type"])
        booking_mode = _parse_booking_mode(raw.get("booking_mode"), space_type)
        if space_type == SpaceType.MAIN_HALL or code == "main-hall":
            booking_mode = BookingMode.INFO_ONLY
            pool_units = None
            unit_seats = None
        else:
            pool_units = raw.get("pool_units")
            if pool_units is None:
                pool_units = raw.get("sori_count")
            unit_seats = raw.get("unit_seats")

        notes_uz = raw.get("notes_uz") if "notes_uz" in raw else raw.get("note")
        details_pending = bool(raw.get("details_pending", False))
        seed_is_active = bool(raw.get("is_active", True))

        existing = (
            await session.execute(select(Space).where(Space.code == code))
        ).scalar_one_or_none()

        common_fields: dict[str, Any] = {
            "type": space_type,
            "name_uz": raw["name_uz"],
            "name_ru": raw.get("name_ru"),
            "name_en": raw.get("name_en"),
            "capacity_min": raw.get("capacity_min"),
            "capacity_max": raw.get("capacity_max"),
            "seating": raw.get("seating"),
            "tv_inch": raw.get("tv_inch"),
            "smart_tv": bool(raw.get("smart_tv", False)),
            "air_conditioning": raw.get("air_conditioning"),
            "call_button": raw.get("call_button"),
            "notes_uz": notes_uz,
            "notes_ru": raw.get("notes_ru"),
            "notes_en": raw.get("notes_en"),
            "price_tiyin": _uzs_to_tiyin(raw.get("price_uzs")),
            "min_order_tiyin": _uzs_to_tiyin(raw.get("min_order_uzs")),
            "booking_mode": booking_mode,
            "pool_units": pool_units,
            "unit_seats": unit_seats,
            "alcohol_allowed": raw.get("alcohol_allowed"),
            "details_pending": details_pending,
            "sort_order": int(raw.get("sort_order", idx)),
            "svg_shape": raw.get("svg_shape"),
        }

        if existing is None:
            space = Space(code=code, is_active=seed_is_active, **common_fields)
            session.add(space)
            effective_active = seed_is_active
        else:
            for key, value in common_fields.items():
                setattr(existing, key, value)
            # Preserve manually toggled is_active on re-seed
            effective_active = existing.is_active

        report.spaces_total += 1
        if effective_active:
            report.spaces_active += 1
        if details_pending:
            report.spaces_details_pending.append(code)

    await session.flush()


async def upsert_menu(
    session: AsyncSession,
    payload: dict[str, Any],
    report: SeedReport,
) -> None:
    """Idempotently upsert categories, menu_items, and menu_item_variants."""
    category_map: dict[str, Category] = {}
    for raw_cat in payload.get("categories", []):
        code = str(raw_cat["code"])
        existing_cat = (
            await session.execute(select(Category).where(Category.code == code))
        ).scalar_one_or_none()
        if existing_cat is None:
            category = Category(
                code=code,
                name_uz=raw_cat["name_uz"],
                name_ru=raw_cat.get("name_ru"),
                name_en=raw_cat.get("name_en"),
                sort_order=int(raw_cat.get("sort_order", 0)),
            )
            session.add(category)
            await session.flush()
        else:
            existing_cat.name_uz = raw_cat["name_uz"]
            existing_cat.name_ru = raw_cat.get("name_ru")
            existing_cat.name_en = raw_cat.get("name_en")
            existing_cat.sort_order = int(raw_cat.get("sort_order", 0))
            category = existing_cat
        category_map[code] = category
        report.categories_count += 1

    for raw_item in payload.get("menu_items", []):
        cat_code = str(raw_item["category"])
        category = category_map[cat_code]
        item_code = str(raw_item.get("code") or f"{cat_code}:{_slugify(raw_item['name_uz'])}")
        unit, unit_label = _parse_menu_unit(str(raw_item["unit"]))
        raw_review = raw_item.get("needs_review")
        needs_review = bool(raw_review)
        needs_review_note = raw_review if isinstance(raw_review, str) else None
        price_on_request = bool(raw_item.get("price_on_request", False))
        seed_in_stock = bool(raw_item.get("in_stock", True))

        existing_item = (
            await session.execute(select(MenuItem).where(MenuItem.code == item_code))
        ).scalar_one_or_none()

        item_fields: dict[str, Any] = {
            "category_id": category.id,
            "name_uz": raw_item["name_uz"],
            "name_ru": raw_item.get("name_ru"),
            "name_en": raw_item.get("name_en"),
            "unit": unit,
            "unit_label": unit_label,
            "price_tiyin": _uzs_to_tiyin(raw_item.get("price_uzs")),
            "price_on_request": price_on_request,
            "requires_preorder": bool(raw_item.get("requires_preorder", False)),
            "is_popular": bool(raw_item.get("is_popular", False)),
            "needs_review": needs_review,
            "needs_review_note": needs_review_note,
            "image_url": raw_item.get("image_url"),
            "sort_order": int(raw_item.get("sort_order", 0)),
        }

        if existing_item is None:
            menu_item = MenuItem(code=item_code, in_stock=seed_in_stock, **item_fields)
            session.add(menu_item)
            await session.flush()
        else:
            for key, value in item_fields.items():
                setattr(existing_item, key, value)
            # Preserve manually toggled in_stock on re-seed
            menu_item = existing_item

        variants: list[dict[str, Any]] = raw_item.get("variants") or []
        if variants:
            report.menu_items_with_variants += 1
        for v_idx, raw_variant in enumerate(variants, start=1):
            label = str(raw_variant["label"])
            existing_variant = (
                await session.execute(
                    select(MenuItemVariant).where(
                        MenuItemVariant.item_id == menu_item.id,
                        MenuItemVariant.label == label,
                    )
                )
            ).scalar_one_or_none()
            variant_price = _uzs_to_tiyin(raw_variant["price_uzs"]) or 0
            if existing_variant is None:
                session.add(
                    MenuItemVariant(
                        item_id=menu_item.id,
                        label=label,
                        price_tiyin=variant_price,
                        sort_order=v_idx,
                    )
                )
            else:
                existing_variant.price_tiyin = variant_price
                existing_variant.sort_order = v_idx

        report.menu_items_count += 1
        if needs_review:
            report.needs_review_items.append((menu_item.name_uz, needs_review_note))
        if price_on_request:
            report.price_on_request_items.append(menu_item.name_uz)

    await session.flush()


async def seed_database(
    session: AsyncSession,
    seed_path: Path = DEFAULT_SEED_PATH,
) -> SeedReport:
    """Execute idempotent seed import on an open AsyncSession and return SeedReport."""
    payload = load_seed_payload(seed_path)
    report = SeedReport()

    await upsert_venue_settings(session, payload)
    report.parking_count = await upsert_parking_areas(session, payload)
    await upsert_spaces(session, payload, report)
    await upsert_menu(session, payload, report)
    return report


def format_seed_report(report: SeedReport) -> str:
    """Format a human-readable summary of the seed import."""
    lines = [
        "=== ASR Choyxonasi Seed Import Hisoboti ===",
        f"Avtoturargohlar: {report.parking_count}",
        f"Joylar (spaces): {report.spaces_total} ta (faol: {report.spaces_active} ta)",
        (
            f"Tafsiloti kutilayotgan joylar (details_pending): "
            f"{len(report.spaces_details_pending)} ta "
            f"({', '.join(report.spaces_details_pending) or '-'})"
        ),
        f"Kategoriyalar: {report.categories_count} ta",
        f"Taomlar (menu_items): {report.menu_items_count} ta "
        f"(variantli: {report.menu_items_with_variants} ta)",
        f"Narxi so'rov bo'yicha (price_on_request): "
        f"{', '.join(report.price_on_request_items) or '-'}",
        f"Tekshirish talab etiladigan taomlar (needs_review): {len(report.needs_review_items)} ta",
    ]
    for name, note in report.needs_review_items:
        lines.append(f"  - {name}: {note or 'tasdiqlash kerak'}")
    return "\n".join(lines)


async def run_seed(seed_path: Path = DEFAULT_SEED_PATH) -> SeedReport:
    """Execute full database seed inside a transaction."""
    async with async_session_factory() as session:
        async with session.begin():
            report = await seed_database(session, seed_path)
    logger.info(
        "seed_completed",
        spaces=report.spaces_total,
        spaces_active=report.spaces_active,
        categories=report.categories_count,
        menu_items=report.menu_items_count,
        variants=report.menu_items_with_variants,
    )
    return report


def main() -> None:
    configure_logging()
    report = asyncio.run(run_seed())
    print(format_seed_report(report))


if __name__ == "__main__":
    main()
