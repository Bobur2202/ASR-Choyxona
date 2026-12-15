"use client";

import { Minus, Plus, Users } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./button";

export function GuestCounter({
  value,
  onChange,
  min = 1,
  max = 80,
  label = "Mehmonlar soni",
  unitLabel = "kishi",
  decreaseLabel = "Kamaytirish",
  increaseLabel = "Ko'paytirish",
  className,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  label?: string;
  unitLabel?: string;
  decreaseLabel?: string;
  increaseLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 rounded-lg border border-border bg-card px-4 py-3",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        <Users className="h-5 w-5 text-primary" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium text-foreground">{label}</p>
          <p
            aria-live="polite"
            className="text-xs font-semibold tabular-nums text-muted-foreground"
          >
            {value} {unitLabel}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label={decreaseLabel}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </Button>
        <span className="w-8 text-center text-base font-semibold tabular-nums">
          {value}
        </span>
        <Button
          variant="outline"
          size="icon"
          aria-label={increaseLabel}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
