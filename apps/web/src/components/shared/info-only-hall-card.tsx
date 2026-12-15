"use client";

import { Badge, Card, CardContent, CardHeader, CardTitle } from "@asr/ui";
import { Ban, Phone, Users } from "lucide-react";

export function InfoOnlyHallCard({
  name,
  typeLabel,
  noAlcoholLabel,
  infoTitle,
  infoDescription,
  phone,
  callLabel,
  capacityLabel,
}: {
  name: string;
  typeLabel: string;
  noAlcoholLabel: string;
  infoTitle: string;
  infoDescription: string;
  phone?: string | null;
  callLabel: string;
  capacityLabel?: string | null;
}) {
  return (
    <Card>
      <CardHeader className="space-y-2 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="accent">{typeLabel}</Badge>
            <Badge variant="outline">
              <Ban className="mr-1 h-3 w-3" aria-hidden="true" />
              {noAlcoholLabel}
            </Badge>
          </div>
          {capacityLabel ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {capacityLabel}
            </span>
          ) : null}
        </div>
        <CardTitle className="text-lg">{name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="rounded-lg border border-border/80 bg-muted/40 p-3">
          <p className="font-semibold text-foreground">{infoTitle}</p>
          <p className="mt-1 text-xs text-muted-foreground">{infoDescription}</p>
        </div>
        {phone ? (
          <a
            href={`tel:${phone}`}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted"
          >
            <Phone className="h-4 w-4 text-primary" aria-hidden="true" />
            {callLabel}
          </a>
        ) : null}
      </CardContent>
    </Card>
  );
}
