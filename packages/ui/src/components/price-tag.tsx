import { formatUzsFromTiyin } from "@asr/shared";
import { cn } from "../lib/utils";

export interface PriceTagProps {
  tiyin: number | null | undefined;
  priceOnRequest?: boolean;
  currencySuffix?: string;
  onRequestLabel?: string;
  prefix?: string;
  className?: string;
}

export function PriceTag({
  tiyin,
  priceOnRequest = false,
  currencySuffix = "so'm",
  onRequestLabel = "so'rov bo'yicha",
  prefix,
  className,
}: PriceTagProps) {
  const formatted =
    priceOnRequest || tiyin === null || tiyin === undefined
      ? null
      : formatUzsFromTiyin(tiyin, currencySuffix);

  return (
    <span
      className={cn(
        "inline-flex items-baseline gap-1 font-semibold tabular-nums text-foreground",
        formatted === null && "text-sm font-medium text-muted-foreground",
        className,
      )}
    >
      {prefix ? <span className="text-xs font-normal text-muted-foreground">{prefix}</span> : null}
      <span>{formatted ?? onRequestLabel}</span>
    </span>
  );
}
