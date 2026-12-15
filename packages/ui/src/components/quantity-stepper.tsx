"use client";

import { Minus, Plus } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./button";

export function QuantityStepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max = 50,
  unitLabel,
  decreaseLabel = "Kamaytirish",
  increaseLabel = "Qo'shish",
  className,
}: {
  value: number;
  onChange: (next: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unitLabel?: string;
  decreaseLabel?: string;
  increaseLabel?: string;
  className?: string;
}) {
  const roundToStep = (raw: number) => Math.round(raw * 100) / 100;

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      <Button
        variant="outline"
        size="icon"
        aria-label={decreaseLabel}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, roundToStep(value - step)))}
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </Button>
      <span
        aria-live="polite"
        className="min-w-[3.25rem] text-center text-sm font-semibold tabular-nums"
      >
        {Number.isInteger(value) ? value : value.toFixed(1)}
        {unitLabel ? ` ${unitLabel}` : ""}
      </span>
      <Button
        variant="default"
        size="icon"
        aria-label={increaseLabel}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, roundToStep(value + step)))}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
