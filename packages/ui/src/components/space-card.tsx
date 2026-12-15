"use client";

import { Bell, Snowflake, Tv, Users } from "lucide-react";
import { cn } from "../lib/utils";
import { Badge } from "./badge";
import { Button } from "./button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./card";
import { MediaPlaceholder } from "./media-placeholder";
import { PriceTag } from "./price-tag";

export interface SpaceCardData {
  name: string;
  typeLabel: string;
  imageUrl?: string | null;
  capacityMin?: number | null;
  capacityMax?: number | null;
  seatingLabels?: string[] | null;
  tvInch?: number | null;
  smartTv?: boolean;
  airConditioning?: boolean | null;
  callButton?: boolean | null;
  priceTiyin?: number | null;
  notes?: string | null;
}

export function SpaceCard({
  space,
  actionLabel = "Band qilish",
  mediaTitle,
  mediaHint,
  capacityUnit = "kishi",
  onRequestLabel = "kelishiladi",
  onSelect,
  className,
}: {
  space: SpaceCardData;
  actionLabel?: string;
  mediaTitle?: string;
  mediaHint?: string;
  capacityUnit?: string;
  onRequestLabel?: string;
  onSelect?: () => void;
  className?: string;
}) {
  const capacityText =
    space.capacityMin && space.capacityMax
      ? `${space.capacityMin}–${space.capacityMax} ${capacityUnit}`
      : space.capacityMax
        ? `${space.capacityMax} ${capacityUnit}`
        : space.capacityMin
          ? `${space.capacityMin}+ ${capacityUnit}`
          : null;

  return (
    <Card className={cn("flex flex-col overflow-hidden", className)}>
      <div className="p-3 pb-0">
        {space.imageUrl ? (
          <img
            src={space.imageUrl}
            alt={space.name}
            className="h-44 w-full rounded-md object-cover"
          />
        ) : (
          <MediaPlaceholder
            title={mediaTitle ?? space.name}
            hint={mediaHint}
            className="h-44 min-h-0"
          />
        )}
      </div>

      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="accent">{space.typeLabel}</Badge>
          {capacityText ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {capacityText}
            </span>
          ) : null}
        </div>
        <CardTitle className="pt-1">{space.name}</CardTitle>
        {space.notes ? <CardDescription>{space.notes}</CardDescription> : null}
      </CardHeader>

      <CardContent className="flex-1 space-y-2 pb-3">
        <div className="flex flex-wrap gap-1.5">
          {space.seatingLabels?.map((seat) => (
            <Badge key={seat} variant="secondary">
              {seat}
            </Badge>
          ))}
          {space.tvInch ? (
            <Badge variant="outline">
              <Tv className="mr-1 h-3 w-3" aria-hidden="true" />
              {space.tvInch}&quot;{space.smartTv ? " Smart" : ""}
            </Badge>
          ) : space.smartTv ? (
            <Badge variant="outline">
              <Tv className="mr-1 h-3 w-3" aria-hidden="true" />
              Smart TV
            </Badge>
          ) : null}
          {space.airConditioning === true ? (
            <Badge variant="outline">
              <Snowflake className="mr-1 h-3 w-3" aria-hidden="true" />
              Konditsioner
            </Badge>
          ) : null}
          {space.callButton === true ? (
            <Badge variant="outline">
              <Bell className="mr-1 h-3 w-3" aria-hidden="true" />
              Chaqiruv
            </Badge>
          ) : null}
        </div>
      </CardContent>

      <CardFooter className="items-center justify-between border-t border-border/70 pt-3">
        <PriceTag
          tiyin={space.priceTiyin}
          onRequestLabel={onRequestLabel}
        />
        {onSelect ? (
          <Button size="default" onClick={onSelect}>
            {actionLabel}
          </Button>
        ) : null}
      </CardFooter>
    </Card>
  );
}
