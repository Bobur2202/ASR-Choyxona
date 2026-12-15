"use client";

import { cn } from "../lib/utils";

export interface TimeSlotItem {
  id: string;
  label: string;
  available: boolean;
  remainingUnits?: number | null;
}

export function TimeSlotGrid({
  slots,
  selectedId,
  onSelect,
  unitsSuffix = "stol",
  emptyLabel = "Bo'sh vaqtlar topilmadi",
  className,
}: {
  slots: readonly TimeSlotItem[];
  selectedId?: string | null;
  onSelect: (slot: TimeSlotItem) => void;
  unitsSuffix?: string;
  emptyLabel?: string;
  className?: string;
}) {
  if (slots.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
        {emptyLabel}
      </p>
    );
  }

  return (
    <div
      className={cn(
        "grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6",
        className,
      )}
    >
      {slots.map((slot) => {
        const selected = slot.id === selectedId;
        return (
          <button
            key={slot.id}
            type="button"
            disabled={!slot.available}
            aria-pressed={selected}
            onClick={() => onSelect(slot)}
            className={cn(
              "flex min-h-[44px] flex-col items-center justify-center rounded-md border px-2 py-2 text-xs font-semibold tabular-nums transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-40",
              selected
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : slot.available
                  ? "border-border bg-card text-foreground hover:border-primary/50 hover:bg-muted"
                  : "border-border bg-muted text-muted-foreground line-through",
            )}
          >
            <span>{slot.label}</span>
            {slot.available &&
            slot.remainingUnits !== undefined &&
            slot.remainingUnits !== null ? (
              <span className="text-[10px] font-normal opacity-80">
                {slot.remainingUnits} {unitsSuffix}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
