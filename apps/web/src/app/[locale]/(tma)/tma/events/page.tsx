"use client";

import { pickLocalizedText } from "@asr/shared";
import { Chip } from "@asr/ui";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { EventRequestForm } from "@/components/shared/event-request-form";
import { LoadingPanel } from "@/components/shared/state-panels";
import { fetchPublicSpaces } from "@/lib/api-client";

export default function TmaEventsPage() {
  const locale = useLocale();
  const t = useTranslations("tmaFlow");
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null);

  const spacesQuery = useQuery({
    queryKey: ["public-spaces"],
    queryFn: fetchPublicSpaces,
  });

  const largeSpaces = (spacesQuery.data ?? []).filter(
    (s) =>
      s.booking_mode === "event_request" ||
      (s.capacity_max !== null && s.capacity_max >= 16),
  );

  if (spacesQuery.isLoading) {
    return <LoadingPanel />;
  }

  const activeSpace = largeSpaces.find((s) => s.id === selectedSpaceId) ?? null;

  return (
    <div className="space-y-4">
      {largeSpaces.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            {t("selectHallForEvent")}
          </p>
          <div className="flex flex-wrap gap-2">
            {largeSpaces.map((sp) => {
              const label =
                pickLocalizedText(locale, {
                  uz: sp.name_uz,
                  ru: sp.name_ru,
                  en: sp.name_en,
                }) ?? sp.name_uz;
              return (
                <Chip
                  key={sp.id}
                  selected={selectedSpaceId === sp.id}
                  onClick={() =>
                    setSelectedSpaceId(selectedSpaceId === sp.id ? null : sp.id)
                  }
                >
                  {label}
                </Chip>
              );
            })}
          </div>
        </div>
      ) : null}

      <EventRequestForm
        spaceId={activeSpace?.id ?? null}
        spaceName={
          activeSpace
            ? (pickLocalizedText(locale, {
                uz: activeSpace.name_uz,
                ru: activeSpace.name_ru,
                en: activeSpace.name_en,
              }) ?? activeSpace.name_uz)
            : undefined
        }
      />
    </div>
  );
}
