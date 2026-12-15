from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.booking import Booking
from app.models.engagement import AuditLog, Notification, Review
from app.models.enums import UserRole
from app.models.order import Order
from app.models.space import SpaceBlock
from app.models.user import User

ROLE_PRIORITY: dict[UserRole, int] = {
    UserRole.CLIENT: 0,
    UserRole.WAITER: 1,
    UserRole.KITCHEN: 2,
    UserRole.MANAGER: 3,
    UserRole.OWNER: 4,
}


def pick_higher_role(first: UserRole, second: UserRole) -> UserRole:
    """Return whichever role holds higher privilege."""
    return first if ROLE_PRIORITY[first] >= ROLE_PRIORITY[second] else second


class UserRepository:
    """Persistence operations and account merging for users."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, user_id: int) -> User | None:
        result = await self.session.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def get_by_telegram_id(self, telegram_id: int) -> User | None:
        result = await self.session.execute(
            select(User).where(User.telegram_id == telegram_id)
        )
        return result.scalar_one_or_none()

    async def get_by_phone(self, phone: str) -> User | None:
        result = await self.session.execute(select(User).where(User.phone == phone))
        return result.scalar_one_or_none()

    async def list_users(self, *, limit: int = 100, offset: int = 0) -> list[User]:
        result = await self.session.execute(
            select(User).order_by(User.id.asc()).limit(limit).offset(offset)
        )
        return list(result.scalars().all())

    async def add_user(self, user: User) -> User:
        self.session.add(user)
        await self.session.flush()
        return user

    async def merge_users(self, *, primary: User, duplicate: User) -> User:
        """Merge duplicate account into primary user and reassign foreign keys."""
        if primary.id == duplicate.id:
            return primary

        merged_telegram_id = primary.telegram_id or duplicate.telegram_id
        merged_phone = primary.phone or duplicate.phone
        merged_phone_verified = primary.phone_verified or duplicate.phone_verified
        merged_role = pick_higher_role(primary.role, duplicate.role)
        merged_name = (
            primary.full_name
            if primary.full_name and primary.full_name != "Mehmon"
            else duplicate.full_name
        )

        # Reassign all user foreign keys before deleting duplicate
        await self.session.execute(
            update(Booking).where(Booking.user_id == duplicate.id).values(user_id=primary.id)
        )
        await self.session.execute(
            update(Booking)
            .where(Booking.created_by_staff_id == duplicate.id)
            .values(created_by_staff_id=primary.id)
        )
        await self.session.execute(
            update(Order).where(Order.user_id == duplicate.id).values(user_id=primary.id)
        )
        await self.session.execute(
            update(Review).where(Review.user_id == duplicate.id).values(user_id=primary.id)
        )
        await self.session.execute(
            update(Notification)
            .where(Notification.user_id == duplicate.id)
            .values(user_id=primary.id)
        )
        await self.session.execute(
            update(AuditLog)
            .where(AuditLog.actor_user_id == duplicate.id)
            .values(actor_user_id=primary.id)
        )
        await self.session.execute(
            update(SpaceBlock)
            .where(SpaceBlock.created_by_staff_id == duplicate.id)
            .values(created_by_staff_id=primary.id)
        )

        # Clear unique identifiers on duplicate before deleting to avoid unique conflict on flush
        duplicate.telegram_id = None
        duplicate.phone = None
        await self.session.flush()
        await self.session.delete(duplicate)
        await self.session.flush()

        primary.telegram_id = merged_telegram_id
        primary.phone = merged_phone
        primary.phone_verified = merged_phone_verified
        primary.role = merged_role
        primary.full_name = merged_name
        await self.session.flush()
        return primary
