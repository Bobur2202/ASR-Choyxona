"use client";

import { BottomSheet } from "./bottom-sheet";
import { PriceTag } from "./price-tag";

export interface DishVariantOption {
  id: string | number;
  label: string;
  priceTiyin: number;
}

export function VariantSheet({
  open,
  onClose,
  title,
  description,
  variants,
  selectedId,
  onSelect,
  currencySuffix = "so'm",
  closeLabel = "Yopish",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  variants: readonly DishVariantOption[];
  selectedId?: string | number | null;
  onSelect: (variant: DishVariantOption) => void;
  currencySuffix?: string;
  closeLabel?: string;
}) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      closeLabel={closeLabel}
    >
      <div className="space-y-2">
        {variants.map((variant) => {
          const active = variant.id === selectedId;
          return (
            <button
              key={variant.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                onSelect(variant);
                onClose();
              }}
              className={`flex min-h-[48px] w-full items-center justify-between rounded-lg border px-4 py-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                active
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              <span className="text-sm font-semibold">{variant.label}</span>
              <PriceTag tiyin={variant.priceTiyin} currencySuffix={currencySuffix} />
            </button>
          );
        })}
      </div>
    </BottomSheet>
  );
}
