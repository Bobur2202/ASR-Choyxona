import asyncio
import math
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.exceptions import (
    BadRequestException,
    ConflictException,
    ForbiddenException,
    NotFoundException,
)
from app.models.booking import Booking, EventRequest
from app.models.enums import (
    BookingMode,
    BookingPurpose,
    BookingSource,
    BookingStatus,
    EventRequestStatus,
    SpaceType,
)
from app.models.space import Space, SpaceUnit
from app.models.types import TimeRange
from app.models.user import User
from app.models.venue import VenueSettings
from app.repositories.booking_repository import BookingRepository
from app.schemas.booking import AvailabilitySlot, SpaceAvailabilityRead
from app.services.audit_service import AuditService
from app.services.notification_service import NotificationService

# In-process lock per space for non-PostgreSQL backends (e.g. SQLite tests)
_SQLITE_SPACE_LOCKS: dict[int, asyncio.Lock] = defaultdict(asyncio.Lock)
SLOT_STEP_MINUTES = 30


def _parse_hhmm(value: str) -> time:
    hour_str, minute_str = value.split(":", 1)
    return time(hour=int(hour_str), minute=int(minute_str))


def _allocate_pool_units(
    *,
    space: Space,
    active_units: list[SpaceUnit],
    used_units: int,
    guests_count: int,
) -> tuple[bool, int | None, int, bool]:
    """Resolve mixed-size space_units or uniform pool_units allocation.

    Returns (configured, units_needed, remaining_units, fits).
    """
    if active_units:
        total_units = len(active_units)
        remaining = max(0, total_units - used_units)
        # Prefer single smallest-fit table if available
        if any(u.seats >= guests_count for u in active_units):
            needed = 1
        else:
            acc = 0
            needed = 0
            for seats in sorted((u.seats for u in active_units), reverse=True):
                acc += seats
                needed += 1
                if acc >= guests_count:
                    break
            if acc < guests_count:
                return True, needed, remaining, False

        sorted_desc = sorted((u.seats for u in active_units), reverse=True)
        fits = (
            remaining >= needed
            and sum(sorted_desc[:remaining]) >= guests_count
        )
        return True, needed, remaining, fits

    if not space.pool_units or not space.unit_seats:
        return False, None, 0, False

    needed = math.ceil(guests_count / space.unit_seats)
    remaining = max(0, space.pool_units - used_units)
    fits = used_units + needed <= space.pool_units
    return True, needed, remaining, fits


def _matches_space_filters(
    space: Space,
    *,
    guests: int | None,
    seating: str | None,
    vip: bool | None,
    tv: bool | None,
    ac: bool | None,
) -> bool:
    """Filter active spaces while never excluding spaces for null unrequested attributes."""
    if guests is not None and space.capacity_max is not None and guests > space.capacity_max:
        return False
    if seating is not None:
        if space.seating is None or seating not in space.seating:
            return False
    if vip is True and space.type != SpaceType.VIP:
        return False
    if tv is True:
        has_tv = (space.tv_inch is not None and space.tv_inch > 0) or space.smart_tv
        if not has_tv:
            return False
    if ac is True and space.air_conditioning is not True:
        return False
    return True


def _parse_cancellation_deadline_hours(policy: str | None) -> int | None:
    """Extract optional minimum cancellation lead hours from venue.cancellation_policy."""
    if policy is None:
        return None
    stripped = policy.strip().lower()
    if stripped.isdigit():
        return int(stripped)
    if stripped.startswith("hours:"):
        raw_num = stripped.split(":", 1)[1].strip()
        if raw_num.isdigit():
            return int(raw_num)
    return None


class BookingService:
    """Domain service enforcing exclusive, pool, buffer, block, and working-hours rules."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = BookingRepository(session)
        self.audit = AuditService(session)

    async def get_availability(
        self,
        *,
        target_date: date,
        time_str: str | None = None,
        guests: int | None = None,
        seating: str | None = None,
        vip: bool | None = None,
        tv: bool | None = None,
        ac: bool | None = None,
    ) -> list[SpaceAvailabilityRead]:
        """Compute 30-minute availability slots for active spaces in Asia/Tashkent."""
        venue = await self.repository.get_venue_settings()
        if venue is None:
            raise NotFoundException(
                code="VENUE_NOT_CONFIGURED",
                message="Choyxona sozlamalari topilmadi.",
            )

        tz = ZoneInfo(venue.timezone)
        exception = await self.repository.get_working_hours_exception(target_date)
        is_closed = exception is not None and exception.is_closed

        work_start_str = (
            exception.work_start
            if exception is not None and exception.work_start is not None
            else venue.work_start
        )
        work_end_str = (
            exception.work_end
            if exception is not None and exception.work_end is not None
            else venue.work_end
        )
        open_dt = datetime.combine(target_date, _parse_hhmm(work_start_str), tzinfo=tz)
        close_dt = datetime.combine(target_date, _parse_hhmm(work_end_str), tzinfo=tz)
        duration = timedelta(minutes=venue.default_booking_duration_minutes)
        buffer_delta = timedelta(minutes=venue.buffer_minutes or 0)
        requested_start = (
            datetime.combine(target_date, _parse_hhmm(time_str), tzinfo=tz)
            if time_str is not None
            else None
        )

        day_start_utc = open_dt.astimezone(UTC)
        day_end_utc = (close_dt + buffer_delta).astimezone(UTC)

        active_spaces = await self.repository.list_active_spaces()
        results: list[SpaceAvailabilityRead] = []

        for space in active_spaces:
            if not _matches_space_filters(
                space,
                guests=guests,
                seating=seating,
                vip=vip,
                tv=tv,
                ac=ac,
            ):
                continue

            if space.booking_mode in (BookingMode.EVENT_REQUEST, BookingMode.INFO_ONLY):
                results.append(
                    SpaceAvailabilityRead(
                        id=space.id,
                        code=space.code,
                        type=space.type,
                        name_uz=space.name_uz,
                        name_ru=space.name_ru,
                        name_en=space.name_en,
                        capacity_min=space.capacity_min,
                        capacity_max=space.capacity_max,
                        seating=space.seating,
                        tv_inch=space.tv_inch,
                        smart_tv=space.smart_tv,
                        air_conditioning=space.air_conditioning,
                        call_button=space.call_button,
                        price_tiyin=space.price_tiyin,
                        min_order_tiyin=space.min_order_tiyin,
                        booking_mode=space.booking_mode,
                        pool_units=space.pool_units,
                        unit_seats=space.unit_seats,
                        alcohol_allowed=space.alcohol_allowed,
                        floor=space.floor,
                        available=False,
                        bookable=False,
                        requires_event_request=space.booking_mode == BookingMode.EVENT_REQUEST,
                        is_closed=is_closed,
                        slots=[],
                    )
                )
                continue

            if is_closed:
                results.append(
                    SpaceAvailabilityRead(
                        id=space.id,
                        code=space.code,
                        type=space.type,
                        name_uz=space.name_uz,
                        name_ru=space.name_ru,
                        name_en=space.name_en,
                        capacity_min=space.capacity_min,
                        capacity_max=space.capacity_max,
                        seating=space.seating,
                        tv_inch=space.tv_inch,
                        smart_tv=space.smart_tv,
                        air_conditioning=space.air_conditioning,
                        call_button=space.call_button,
                        price_tiyin=space.price_tiyin,
                        min_order_tiyin=space.min_order_tiyin,
                        booking_mode=space.booking_mode,
                        pool_units=space.pool_units,
                        unit_seats=space.unit_seats,
                        alcohol_allowed=space.alcohol_allowed,
                        floor=space.floor,
                        available=False,
                        bookable=False,
                        requires_event_request=False,
                        is_closed=True,
                        slots=[],
                    )
                )
                continue

            bookings = await self.repository.list_bookings_for_space(
                space.id,
                from_utc=day_start_utc,
                to_utc=day_end_utc,
            )
            active_bookings = [
                b
                for b in bookings
                if b.status
                in (BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.SEATED)
            ]
            blocks = await self.repository.list_blocks_for_space(space.id)
            active_units = (
                await self.repository.list_active_space_units(space.id)
                if space.booking_mode == BookingMode.POOL
                else []
            )

            slots: list[AvailabilitySlot] = []
            cursor = open_dt
            while cursor + duration <= close_dt:
                slot_end = cursor + duration
                slot_range = TimeRange(
                    start=cursor.astimezone(UTC),
                    end=(slot_end + buffer_delta).astimezone(UTC),
                )
                blocked = any(blk.during.overlaps(slot_range) for blk in blocks)
                overlapping = [b for b in active_bookings if b.during.overlaps(slot_range)]

                remaining_units: int | None = None
                if blocked:
                    slot_available = False
                elif space.booking_mode == BookingMode.EXCLUSIVE:
                    slot_available = len(overlapping) == 0
                else:
                    used_units = sum(b.units_needed or 1 for b in overlapping)
                    configured, _needed, rem, fits = _allocate_pool_units(
                        space=space,
                        active_units=active_units,
                        used_units=used_units,
                        guests_count=guests or 1,
                    )
                    remaining_units = rem if configured else None
                    slot_available = configured and fits

                slots.append(
                    AvailabilitySlot(
                        start_at=cursor,
                        end_at=slot_end,
                        available=slot_available,
                        remaining_units=remaining_units,
                    )
                )
                cursor += timedelta(minutes=SLOT_STEP_MINUTES)

            if requested_start is not None:
                matched = next((s for s in slots if s.start_at == requested_start), None)
                overall_available = matched.available if matched is not None else False
            else:
                overall_available = any(s.available for s in slots)

            results.append(
                SpaceAvailabilityRead(
                    id=space.id,
                    code=space.code,
                    type=space.type,
                    name_uz=space.name_uz,
                    name_ru=space.name_ru,
                    name_en=space.name_en,
                    capacity_min=space.capacity_min,
                    capacity_max=space.capacity_max,
                    seating=space.seating,
                    tv_inch=space.tv_inch,
                    smart_tv=space.smart_tv,
                    air_conditioning=space.air_conditioning,
                    call_button=space.call_button,
                    price_tiyin=space.price_tiyin,
                    min_order_tiyin=space.min_order_tiyin,
                    booking_mode=space.booking_mode,
                    pool_units=space.pool_units,
                    unit_seats=space.unit_seats,
                    alcohol_allowed=space.alcohol_allowed,
                    floor=space.floor,
                    available=overall_available,
                    bookable=True,
                    requires_event_request=False,
                    is_closed=False,
                    slots=slots,
                )
            )

        return results

    def validate_preorder_lead_time(
        self,
        *,
        booking: Booking,
        venue: VenueSettings,
        now_utc: datetime | None = None,
    ) -> None:
        """Enforce preorder_lead_minutes when configured on venue_settings (for P5)."""
        if venue.preorder_lead_minutes is None:
            return
        current = now_utc or datetime.now(UTC)
        lead_required = timedelta(minutes=venue.preorder_lead_minutes)
        if booking.during.start_utc - current < lead_required:
            raise BadRequestException(
                code="PREORDER_LEAD_TIME_NOT_MET",
                message=(
                    f"Oldindan buyurtma kelishdan kamida {venue.preorder_lead_minutes} "
                    "daqiqa oldin berilishi kerak."
                ),
            )

    async def _validate_and_build_range(
        self,
        *,
        venue: VenueSettings,
        space: Space,
        start_at: datetime,
        end_at: datetime,
        guests_count: int,
        purpose: BookingPurpose,
        exclude_booking_id: int | None = None,
    ) -> tuple[TimeRange, bool, int | None]:
        if start_at.tzinfo is None or end_at.tzinfo is None:
            raise BadRequestException(
                code="TIMEZONE_REQUIRED",
                message="Boshlanish va tugash vaqti timezone bilan berilishi shart.",
            )
        if end_at <= start_at:
            raise BadRequestException(
                code="INVALID_TIME_RANGE",
                message="Tugash vaqti boshlanish vaqtidan keyin bo'lishi kerak.",
            )
        if guests_count <= 0:
            raise BadRequestException(
                code="INVALID_GUESTS_COUNT",
                message="Mehmonlar soni musbat bo'lishi kerak.",
            )
        if not space.is_active:
            raise ConflictException(
                code="SPACE_INACTIVE",
                message="Bu joy hozircha band qilish uchun faol emas.",
            )
        if space.booking_mode == BookingMode.EVENT_REQUEST:
            raise BadRequestException(
                code="EVENT_REQUEST_REQUIRED",
                message="Bu zal faqat tadbir so'rovi (event_request) orqali band qilinadi.",
            )
        if space.booking_mode == BookingMode.INFO_ONLY:
            raise ConflictException(
                code="SPACE_NOT_BOOKABLE",
                message="Bu joy bron qilish uchun yopiq (faqat ma'lumot uchun).",
            )
        if purpose == BookingPurpose.IFTAR and not venue.ramadan_mode:
            raise BadRequestException(
                code="RAMADAN_MODE_DISABLED",
                message="Iftorlik broni faqat Ramazon rejimi yoqilganda qabul qilinadi.",
            )
        if space.capacity_max is not None and guests_count > space.capacity_max:
            raise BadRequestException(
                code="CAPACITY_EXCEEDED",
                message=f"Mehmonlar soni joy sig'imidan ({space.capacity_max}) oshib ketdi.",
            )

        tz = ZoneInfo(venue.timezone)
        start_local = start_at.astimezone(tz)
        end_local = end_at.astimezone(tz)
        if start_local.date() != end_local.date():
            raise BadRequestException(
                code="MULTI_DAY_NOT_SUPPORTED",
                message="Bron bir kalendar kun ichida bo'lishi kerak.",
            )

        exception = await self.repository.get_working_hours_exception(start_local.date())
        if exception is not None and exception.is_closed:
            raise ConflictException(
                code="VENUE_CLOSED",
                message="Tanlangan sanada choyxona ishlamaydi.",
            )

        work_start_str = (
            exception.work_start
            if exception is not None and exception.work_start is not None
            else venue.work_start
        )
        work_end_str = (
            exception.work_end
            if exception is not None and exception.work_end is not None
            else venue.work_end
        )
        open_t = _parse_hhmm(work_start_str)
        close_t = _parse_hhmm(work_end_str)
        if start_local.time() < open_t or end_local.time() > close_t:
            raise BadRequestException(
                code="OUTSIDE_WORKING_HOURS",
                message=f"Ish vaqti: {work_start_str}–{work_end_str} ({venue.timezone}).",
            )

        buffer_minutes = venue.buffer_minutes or 0
        buffered_end_utc = end_at.astimezone(UTC) + timedelta(minutes=buffer_minutes)
        during = TimeRange(start=start_at.astimezone(UTC), end=buffered_end_utc)

        overlapping_blocks = await self.repository.list_overlapping_blocks(space.id, during)
        if overlapping_blocks:
            raise ConflictException(
                code="SPACE_BLOCKED",
                message="Tanlangan vaqtda joy texnik yoki ma'muriy sabab bilan yopilgan.",
            )

        overlapping_bookings = await self.repository.list_overlapping_active_bookings(
            space.id,
            during,
            exclude_booking_id=exclude_booking_id,
        )

        is_exclusive = space.booking_mode == BookingMode.EXCLUSIVE
        units_needed: int | None = None

        if is_exclusive:
            if overlapping_bookings:
                raise ConflictException(
                    code="BOOKING_CONFLICT",
                    message="Bu xona tanlangan vaqtda allaqachon band qilingan.",
                )
        else:
            active_units = await self.repository.list_active_space_units(space.id)
            used_units = sum(b.units_needed or 1 for b in overlapping_bookings)
            configured, units_needed, remaining_units, fits = _allocate_pool_units(
                space=space,
                active_units=active_units,
                used_units=used_units,
                guests_count=guests_count,
            )
            if not configured:
                raise BadRequestException(
                    code="POOL_NOT_CONFIGURED",
                    message="Umumiy zal stol soni va o'rin sig'imi sozlanmagan.",
                )
            if not fits:
                raise ConflictException(
                    code="POOL_CAPACITY_EXCEEDED",
                    message="Tanlangan vaqtda bo'sh stollar soni yetarli emas.",
                    details={
                        "pool_units": len(active_units) if active_units else space.pool_units,
                        "used_units": used_units,
                        "remaining_units": remaining_units,
                        "requested_units": units_needed,
                    },
                )

        return during, is_exclusive, units_needed

    async def create_booking(
        self,
        *,
        space_id: int,
        guest_name: str,
        guest_phone: str,
        start_at: datetime,
        end_at: datetime | None = None,
        guests_count: int,
        source: BookingSource = BookingSource.WEB,
        purpose: BookingPurpose = BookingPurpose.REGULAR,
        user_id: int | None = None,
        comment: str | None = None,
        created_by_staff_id: int | None = None,
    ) -> Booking:
        bind = self.session.get_bind()
        if bind.dialect.name == "postgresql":
            return await self._create_booking_tx(
                space_id=space_id,
                guest_name=guest_name,
                guest_phone=guest_phone,
                start_at=start_at,
                end_at=end_at,
                guests_count=guests_count,
                source=source,
                purpose=purpose,
                user_id=user_id,
                comment=comment,
                created_by_staff_id=created_by_staff_id,
            )

        async with _SQLITE_SPACE_LOCKS[space_id]:
            return await self._create_booking_tx(
                space_id=space_id,
                guest_name=guest_name,
                guest_phone=guest_phone,
                start_at=start_at,
                end_at=end_at,
                guests_count=guests_count,
                source=source,
                purpose=purpose,
                user_id=user_id,
                comment=comment,
                created_by_staff_id=created_by_staff_id,
            )

    async def _create_booking_tx(
        self,
        *,
        space_id: int,
        guest_name: str,
        guest_phone: str,
        start_at: datetime,
        end_at: datetime | None,
        guests_count: int,
        source: BookingSource,
        purpose: BookingPurpose,
        user_id: int | None,
        comment: str | None,
        created_by_staff_id: int | None,
    ) -> Booking:
        await self.repository.acquire_space_lock(space_id)

        venue = await self.repository.get_venue_settings()
        if venue is None:
            raise NotFoundException(
                code="VENUE_NOT_CONFIGURED",
                message="Choyxona sozlamalari topilmadi.",
            )

        space = await self.repository.get_space_by_id(space_id)
        if space is None:
            raise NotFoundException(
                code="SPACE_NOT_FOUND",
                message="Tanlangan joy topilmadi.",
            )

        effective_end = end_at or (
            start_at + timedelta(minutes=venue.default_booking_duration_minutes)
        )
        during, is_exclusive, units_needed = await self._validate_and_build_range(
            venue=venue,
            space=space,
            start_at=start_at,
            end_at=effective_end,
            guests_count=guests_count,
            purpose=purpose,
        )

        if source == BookingSource.WALK_IN:
            status = BookingStatus.SEATED
        elif source == BookingSource.PHONE:
            status = BookingStatus.CONFIRMED
        else:
            status = BookingStatus.PENDING

        booking = Booking(
            space_id=space.id,
            user_id=user_id,
            guest_name=guest_name,
            guest_phone=guest_phone,
            during=during,
            guests_count=guests_count,
            units_needed=units_needed,
            status=status,
            source=source,
            purpose=purpose,
            is_exclusive=is_exclusive,
            comment=comment,
            created_by_staff_id=created_by_staff_id,
        )

        try:
            return await self.repository.add_booking(booking)
        except IntegrityError as exc:
            raise ConflictException(
                code="BOOKING_CONFLICT",
                message="Bu xona tanlangan vaqtda allaqachon band qilingan.",
            ) from exc

    async def create_walk_in(
        self,
        *,
        space_id: int,
        staff_user_id: int,
        guests_count: int,
        duration_minutes: int | None = None,
        guest_name: str = "Walk-in mehmon",
        guest_phone: str = "-",
        comment: str | None = None,
    ) -> Booking:
        """One-tap staff walk-in occupancy mark starting now (Asia/Tashkent)."""
        venue = await self.repository.get_venue_settings()
        if venue is None:
            raise NotFoundException(
                code="VENUE_NOT_CONFIGURED",
                message="Choyxona sozlamalari topilmadi.",
            )
        effective_duration = duration_minutes or venue.default_booking_duration_minutes
        tz = ZoneInfo(venue.timezone)
        now_local = datetime.now(tz)
        end_local = now_local + timedelta(minutes=effective_duration)
        return await self.create_booking(
            space_id=space_id,
            guest_name=guest_name,
            guest_phone=guest_phone,
            start_at=now_local,
            end_at=end_local,
            guests_count=guests_count,
            source=BookingSource.WALK_IN,
            comment=comment,
            created_by_staff_id=staff_user_id,
        )

    async def list_user_bookings(self, user_id: int) -> list[Booking]:
        return await self.repository.list_user_bookings(user_id)

    async def confirm_booking(
        self,
        *,
        booking_id: int,
        manager: User,
        settings: Settings,
        ip_address: str | None = None,
    ) -> Booking:
        booking = await self.repository.get_booking_by_id(booking_id)
        if booking is None:
            raise NotFoundException(code="BOOKING_NOT_FOUND", message="Bron topilmadi.")
        if booking.status != BookingStatus.PENDING:
            raise ConflictException(
                code="INVALID_BOOKING_STATUS",
                message="Faqat kutilayotgan (pending) bronni tasdiqlash mumkin.",
            )

        old_status = booking.status.value
        booking.status = BookingStatus.CONFIRMED
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=manager.id,
            action="booking.confirmed",
            entity_type="booking",
            entity_id=booking.id,
            old_values={"status": old_status},
            new_values={"status": booking.status.value},
            ip_address=ip_address,
        )
        await NotificationService(session=self.session, settings=settings).notify_booking_confirmed(
            booking
        )
        return booking

    async def reject_booking(
        self,
        *,
        booking_id: int,
        manager: User,
        settings: Settings,
        reason: str | None = None,
        ip_address: str | None = None,
    ) -> Booking:
        booking = await self.repository.get_booking_by_id(booking_id)
        if booking is None:
            raise NotFoundException(code="BOOKING_NOT_FOUND", message="Bron topilmadi.")
        if booking.status != BookingStatus.PENDING:
            raise ConflictException(
                code="INVALID_BOOKING_STATUS",
                message="Faqat kutilayotgan (pending) bronni rad etish mumkin.",
            )

        old_status = booking.status.value
        booking.status = BookingStatus.CANCELLED
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=manager.id,
            action="booking.rejected",
            entity_type="booking",
            entity_id=booking.id,
            old_values={"status": old_status},
            new_values={"status": booking.status.value, "reason": reason},
            ip_address=ip_address,
        )
        await NotificationService(session=self.session, settings=settings).notify_booking_rejected(
            booking, reason=reason
        )
        return booking

    async def cancel_booking(
        self,
        *,
        booking_id: int,
        actor: User,
        is_staff_override: bool = False,
        now_utc: datetime | None = None,
    ) -> Booking:
        booking = await self.repository.get_booking_by_id(booking_id)
        if booking is None:
            raise NotFoundException(code="BOOKING_NOT_FOUND", message="Bron topilmadi.")
        if not is_staff_override and booking.user_id != actor.id:
            raise ForbiddenException(
                code="NOT_BOOKING_OWNER",
                message="Siz faqat o'zingizning broningizni bekor qila olasiz.",
            )
        if booking.status in (
            BookingStatus.CANCELLED,
            BookingStatus.COMPLETED,
            BookingStatus.NO_SHOW,
        ):
            raise ConflictException(
                code="INVALID_BOOKING_STATUS",
                message="Bu bronni bekor qilib bo'lmaydi.",
            )

        if not is_staff_override:
            venue = await self.repository.get_venue_settings()
            deadline_hours = _parse_cancellation_deadline_hours(
                venue.cancellation_policy if venue else None
            )
            if deadline_hours is not None:
                current = now_utc or datetime.now(UTC)
                if booking.during.start_utc - current < timedelta(hours=deadline_hours):
                    raise BadRequestException(
                        code="CANCELLATION_DEADLINE_PASSED",
                        message=(
                            f"Bronni kamida {deadline_hours} soat oldin bekor qilish mumkin."
                        ),
                    )

        booking.status = BookingStatus.CANCELLED
        await self.session.flush()
        return booking

    async def reschedule_booking(
        self,
        *,
        booking_id: int,
        staff: User,
        new_space_id: int | None = None,
        new_start_at: datetime | None = None,
        new_end_at: datetime | None = None,
        extend_minutes: int | None = None,
        ip_address: str | None = None,
    ) -> Booking:
        booking = await self.repository.get_booking_by_id(booking_id)
        if booking is None:
            raise NotFoundException(code="BOOKING_NOT_FOUND", message="Bron topilmadi.")
        if booking.status not in (
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.SEATED,
        ):
            raise ConflictException(
                code="INVALID_BOOKING_STATUS",
                message="Yakunlangan yoki bekor qilingan bronni ko'chirib bo'lmaydi.",
            )

        venue = await self.repository.get_venue_settings()
        if venue is None:
            raise NotFoundException(code="VENUE_NOT_CONFIGURED", message="Sozlamalar topilmadi.")

        target_space_id = new_space_id or booking.space_id
        space = await self.repository.get_space_by_id(target_space_id)
        if space is None:
            raise NotFoundException(code="SPACE_NOT_FOUND", message="Tanlangan joy topilmadi.")

        buffer_delta = timedelta(minutes=venue.buffer_minutes or 0)
        current_raw_end = booking.during.end_utc - buffer_delta
        if current_raw_end <= booking.during.start_utc:
            current_raw_end = booking.during.end_utc

        effective_start = new_start_at or booking.during.start_utc
        if extend_minutes is not None:
            effective_end = current_raw_end + timedelta(minutes=extend_minutes)
        elif new_end_at is not None:
            effective_end = new_end_at
        else:
            effective_end = effective_start + (current_raw_end - booking.during.start_utc)

        bind = self.session.get_bind()
        if bind.dialect.name != "postgresql":
            async with _SQLITE_SPACE_LOCKS[target_space_id]:
                during, is_exclusive, units_needed = await self._validate_and_build_range(
                    venue=venue,
                    space=space,
                    start_at=effective_start,
                    end_at=effective_end,
                    guests_count=booking.guests_count,
                    purpose=booking.purpose,
                    exclude_booking_id=booking.id,
                )
        else:
            await self.repository.acquire_space_lock(target_space_id)
            during, is_exclusive, units_needed = await self._validate_and_build_range(
                venue=venue,
                space=space,
                start_at=effective_start,
                end_at=effective_end,
                guests_count=booking.guests_count,
                purpose=booking.purpose,
                exclude_booking_id=booking.id,
            )

        old_values = {
            "space_id": booking.space_id,
            "start_at": booking.during.start_utc.isoformat(),
            "end_at": booking.during.end_utc.isoformat(),
        }
        booking.space_id = target_space_id
        booking.during = during
        booking.is_exclusive = is_exclusive
        booking.units_needed = units_needed

        try:
            await self.session.flush()
        except IntegrityError as exc:
            raise ConflictException(
                code="BOOKING_CONFLICT",
                message="Ko'chirilayotgan vaqtda xona band.",
            ) from exc

        await self.audit.log_action(
            actor_user_id=staff.id,
            action="booking.rescheduled",
            entity_type="booking",
            entity_id=booking.id,
            old_values=old_values,
            new_values={
                "space_id": booking.space_id,
                "start_at": booking.during.start_utc.isoformat(),
                "end_at": booking.during.end_utc.isoformat(),
            },
            ip_address=ip_address,
        )
        return booking

    async def mark_no_show(
        self, *, booking_id: int, staff: User, ip_address: str | None = None
    ) -> Booking:
        booking = await self.repository.get_booking_by_id(booking_id)
        if booking is None:
            raise NotFoundException(code="BOOKING_NOT_FOUND", message="Bron topilmadi.")
        if booking.status not in (BookingStatus.PENDING, BookingStatus.CONFIRMED):
            raise ConflictException(
                code="INVALID_BOOKING_STATUS",
                message="Faqat kelmagan faol bronni no_show deb belgilash mumkin.",
            )
        old_status = booking.status.value
        booking.status = BookingStatus.NO_SHOW
        await self.session.flush()
        await self.audit.log_action(
            actor_user_id=staff.id,
            action="booking.no_show",
            entity_type="booking",
            entity_id=booking.id,
            old_values={"status": old_status},
            new_values={"status": booking.status.value},
            ip_address=ip_address,
        )
        return booking

    async def complete_booking(
        self, *, booking_id: int, staff: User, ip_address: str | None = None
    ) -> Booking:
        booking = await self.repository.get_booking_by_id(booking_id)
        if booking is None:
            raise NotFoundException(code="BOOKING_NOT_FOUND", message="Bron topilmadi.")
        if booking.status not in (BookingStatus.CONFIRMED, BookingStatus.SEATED):
            raise ConflictException(
                code="INVALID_BOOKING_STATUS",
                message="Faqat tasdiqlangan yoki o'tirgan bronni yakunlash mumkin.",
            )
        old_status = booking.status.value
        booking.status = BookingStatus.COMPLETED
        await self.session.flush()
        await self.audit.log_action(
            actor_user_id=staff.id,
            action="booking.completed",
            entity_type="booking",
            entity_id=booking.id,
            old_values={"status": old_status},
            new_values={"status": booking.status.value},
            ip_address=ip_address,
        )
        return booking

    async def create_event_request(
        self,
        *,
        space_id: int | None,
        event_type: str,
        event_date: date,
        guests_count: int,
        name: str,
        phone: str,
        comment: str | None = None,
    ) -> EventRequest:
        if guests_count <= 0:
            raise BadRequestException(
                code="INVALID_GUESTS_COUNT",
                message="Mehmonlar soni musbat bo'lishi kerak.",
            )
        if space_id is not None:
            space = await self.repository.get_space_by_id(space_id)
            if space is None:
                raise NotFoundException(
                    code="SPACE_NOT_FOUND",
                    message="Tanlangan zal topilmadi.",
                )

        req = EventRequest(
            space_id=space_id,
            event_type=event_type,
            event_date=event_date,
            guests_count=guests_count,
            name=name,
            phone=phone,
            comment=comment,
            status=EventRequestStatus.NEW,
        )
        return await self.repository.add_event_request(req)
