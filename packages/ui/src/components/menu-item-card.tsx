"use client";

import { ChevronDown, Sparkles } from "lucide-react";
import { cn } from "../lib/utils";
import { Badge } from "./badge";
import { Button } from "./button";
import { Card, CardContent, CardFooter } from "./card";
import { MediaPlaceholder } from "./media-placeholder";
import { PriceTag } from "./price-tag";
import { QuantityStepper } from "./quantity-stepper";

export interface MenuItemCardData {
  name: string;
  unit: "portion" | "kg" | "piece" | "bottle";
  unitLabel?: string | null;
  priceTiyin?: number | null;
  priceOnRequest?: boolean;
  requiresPreorder?: boolean;
  isPopular?: boolean;
  hasVariants?: boolean;
  imageUrl?: string | null;
}

export function MenuItemCard({
  item,
  quantity = 0,
  onQuantityChange,
  onOpenVariants,
  popularLabel = "Mashhur",
  preorderLabel = "Oldindan zakaz",
  variantsButtonLabel = "Variant tanlash",
  onRequestLabel = "so'rov bo'yicha",
  currencySuffix = "so'm",
  className,
}: {
  item: MenuItemCardData;
  quantity?: number;
  onQuantityChange?: (nextQty: number) => void;
  onOpenVariants?: () => void;
  popularLabel?: string;
  preorderLabel?: string;
  variantsButtonLabel?: string;
  onRequestLabel?: string;
  currencySuffix?: string;
  className?: string;
}) {
  const step = item.unit === "kg" ? 0.5 : 1;

  return (
    <Card className={cn("flex flex-col justify-between overflow-hidden", className)}>
      <CardContent className="flex gap-3 p-4">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-md">
          {item.imageUrl ? (
            <img
              src={item.imageUrl}
              alt={item.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <MediaPlaceholder
              title=""
              aspect="square"
              className="h-full min-h-0 px-1 py-1 [&_div]:mb-0 [&_p]:hidden"
            />
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between">
          <div>
            <div className="flex flex-wrap gap-1.5 pb-1">
              {item.isPopular ? (
                <Badge variant="accent">
                  <Sparkles className="mr-1 h-3 w-3" aria-hidden="true" />
                  {popularLabel}
                </Badge>
              ) : null}
              {item.requiresPreorder ? (
                <Badge variant="secondary">{preorderLabel}</Badge>
              ) : null}
            </div>
            <h4 className="font-display text-base font-semibold text-foreground">
              {item.name}
            </h4>
            {item.unitLabel ? (
              <p className="text-xs text-muted-foreground">{item.unitLabel}</p>
            ) : null}
          </div>

          <PriceTag
            tiyin={item.priceTiyin}
            priceOnRequest={item.priceOnRequest}
            onRequestLabel={onRequestLabel}
            currencySuffix={currencySuffix}
            className="pt-2 text-sm"
          />
        </div>
      </CardContent>

      <CardFooter className="justify-end border-t border-border/60 pt-3">
        {item.hasVariants && onOpenVariants ? (
          <Button variant="outline" size="default" onClick={onOpenVariants}>
            {variantsButtonLabel}
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : item.priceOnRequest ? null : onQuantityChange ? (
          <QuantityStepper
            value={quantity}
            onChange={onQuantityChange}
            step={step}
            unitLabel={item.unit === "kg" ? "kg" : undefined}
          />
        ) : null}
      </CardFooter>
    </Card>
  );
}
