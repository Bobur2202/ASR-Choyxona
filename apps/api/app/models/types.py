import json
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import JSON, Text, TypeDecorator
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects import postgresql
from sqlalchemy.engine import Dialect
from sqlalchemy.sql.type_api import TypeEngine


def pg_enum[E: StrEnum](enum_cls: type[E], name: str) -> SAEnum:
    """Build a PostgreSQL-native enum preserving enum string values."""
    return SAEnum(
        enum_cls,
        name=name,
        values_callable=lambda obj: [member.value for member in obj],
        native_enum=True,
        create_constraint=True,
    )


JSONBType = JSON().with_variant(postgresql.JSONB(), "postgresql")
TextArrayType = JSON().with_variant(postgresql.ARRAY(Text()), "postgresql")


@dataclass(frozen=True, slots=True)
class TimeRange:
    """Half-open UTC interval [start, end) matching PostgreSQL tstzrange."""

    start: datetime
    end: datetime

    def __post_init__(self) -> None:
        if self.start.tzinfo is None or self.end.tzinfo is None:
            raise ValueError("TimeRange boundaries must be timezone-aware datetimes.")
        if self.end <= self.start:
            raise ValueError("TimeRange end must be strictly after start.")

    @property
    def start_utc(self) -> datetime:
        return self.start.astimezone(UTC)

    @property
    def end_utc(self) -> datetime:
        return self.end.astimezone(UTC)

    def overlaps(self, other: "TimeRange") -> bool:
        """Return True if [start, end) intervals overlap."""
        return self.start_utc < other.end_utc and other.start_utc < self.end_utc


class TstzRangeType(TypeDecorator[TimeRange]):
    """Cross-dialect tstzrange stored natively in PostgreSQL and JSON in SQLite tests."""

    impl = Text
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine[Any]:
        if dialect.name == "postgresql":
            return dialect.type_descriptor(postgresql.TSTZRANGE())
        return dialect.type_descriptor(Text())

    def process_bind_param(
        self,
        value: TimeRange | postgresql.Range[datetime] | None,
        dialect: Dialect,
    ) -> Any:
        if value is None:
            return None

        if isinstance(value, postgresql.Range):
            if value.lower is None or value.upper is None:
                raise ValueError("Bounded TimeRange is required.")
            time_range = TimeRange(start=value.lower, end=value.upper)
        else:
            time_range = value

        if dialect.name == "postgresql":
            return postgresql.Range(
                time_range.start_utc,
                time_range.end_utc,
                bounds="[)",
            )
        return json.dumps([time_range.start_utc.isoformat(), time_range.end_utc.isoformat()])

    def process_result_value(
        self,
        value: Any,
        dialect: Dialect,
    ) -> TimeRange | None:
        if value is None:
            return None

        if isinstance(value, TimeRange):
            return value

        if isinstance(value, postgresql.Range):
            if value.lower is None or value.upper is None:
                return None
            return TimeRange(start=value.lower, end=value.upper)

        if isinstance(value, str):
            raw_start, raw_end = json.loads(value)
            start = datetime.fromisoformat(raw_start)
            end = datetime.fromisoformat(raw_end)
            if start.tzinfo is None:
                start = start.replace(tzinfo=UTC)
            if end.tzinfo is None:
                end = end.replace(tzinfo=UTC)
            return TimeRange(start=start, end=end)

        raise TypeError(f"Unsupported tstzrange result value: {type(value)!r}")
