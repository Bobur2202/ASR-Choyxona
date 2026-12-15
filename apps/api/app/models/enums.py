from enum import StrEnum


class BookingConfirmationMode(StrEnum):
    AUTO = "auto"
    MANUAL = "manual"


class ParkingType(StrEnum):
    PAID = "paid"
    FREE = "free"


class SpaceType(StrEnum):
    PRIVATE_ROOM = "private_room"
    VIP = "vip"
    BANQUET = "banquet"
    MAIN_HALL = "main_hall"
    SORI_HALL = "sori_hall"


class BookingMode(StrEnum):
    EXCLUSIVE = "exclusive"
    EVENT_REQUEST = "event_request"
    POOL = "pool"
    INFO_ONLY = "info_only"


class SeatingStyle(StrEnum):
    XONTAXTA = "xontaxta"
    DIVAN = "divan"
    STOL_STUL = "stol_stul"


class MediaType(StrEnum):
    IMAGE = "image"
    VIDEO = "video"


class BookingStatus(StrEnum):
    PENDING = "pending"
    CONFIRMED = "confirmed"
    SEATED = "seated"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    NO_SHOW = "no_show"


class BookingSource(StrEnum):
    TMA = "tma"
    WEB = "web"
    PHONE = "phone"
    WALK_IN = "walk_in"


class BookingPurpose(StrEnum):
    REGULAR = "regular"
    IFTAR = "iftar"


class EventRequestStatus(StrEnum):
    NEW = "new"
    CONTACTED = "contacted"
    QUOTED = "quoted"
    CONFIRMED = "confirmed"
    REJECTED = "rejected"


class MenuUnit(StrEnum):
    PORTION = "portion"
    KG = "kg"
    PIECE = "piece"
    BOTTLE = "bottle"


class UserRole(StrEnum):
    CLIENT = "client"
    WAITER = "waiter"
    KITCHEN = "kitchen"
    MANAGER = "manager"
    OWNER = "owner"


class OrderType(StrEnum):
    PREORDER = "preorder"
    DINE_IN = "dine_in"
    TAKEAWAY = "takeaway"


class OrderStatus(StrEnum):
    NEW = "new"
    ACCEPTED = "accepted"
    COOKING = "cooking"
    READY = "ready"
    SERVED = "served"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class WaiterCallType(StrEnum):
    WAITER = "waiter"
    BILL = "bill"


class WaiterCallStatus(StrEnum):
    PENDING = "pending"
    ACKNOWLEDGED = "acknowledged"
    RESOLVED = "resolved"


class NotificationStatus(StrEnum):
    PENDING = "pending"
    SENT = "sent"
    FAILED = "failed"
