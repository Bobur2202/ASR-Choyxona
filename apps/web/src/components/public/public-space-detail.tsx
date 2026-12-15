"use client";

import {
  formatUzsFromTiyin,
  pickLocalizedText,
  type PublicSpace,
  type VenueSettings,
} from "@asr/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  TimeSlotGrid,
  type TimeSlotItem,
} from "@asr/ui";
import { useQuery } from "@tanstack/react-query";
import { Ban, Bell, Snowflake, Tv, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { EventRequestForm } from "@/components/shared/event-request-form";
import { InfoOnlyHallCard } from "@/components/shared/info-only-hall-card";
import { MediaPlaceholder } from "@/components/shared/media-placeholder";
import { LoadingPanel } from "@/components/shared/state-panels";
import { useRouter } from "@/i18n/navigation";
import { todayTashkentIso } from "@/lib/admin-utils";
import { fetchSpacesAvailability, fetchVenueSettings } from "@/lib/api-client";

function SpaceDetailInner({
  space,
  initialVenue,
}: {
  space: PublicSpace;
  initialVenue?: VenueSettings | null;
}) {
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations("tmaFlow");

  const date = searchParams.get("date") || todayTashkentIso();
  const guests = Number(searchParams.get("guests") || space.capacity_min || 4);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);

  const availQuery = useQuery({
    queryKey: ["public-space-detail-avail", space.code, date, guests],
    queryFn: () => fetchSpacesAvailability({ date, guests }),
  });

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
    initialData: initialVenue ?? undefined,
  });

  const availability = availQuery.data?.find((s) => s.code === space.code);

  const slots: TimeSlotItem[] = useMemo(() => {
    if (!availability) return [];
    const isPool = availability.booking_mode === "pool";
    return (availability.slots ?? []).map((s) => {
      const hm = new Date(s.start_at).toLocaleTimeString("en-GB", {
        timeZone: "Asia/Tashkent",
        hour: "2-digit",
        minute: "2-digit",
      });
      return {
        id: hm,
        label: hm,
        available: s.available,
        remainingUnits: isPool ? null : s.remaining_units,
      };
    });
  }, [availability]);

  const name =
    pickLocalizedText(locale, {
      uz: space.name_uz,
      ru: space.name_ru,
      en: space.name_en,
    }) ?? space.name_uz;

  const notes = pickLocalizedText(locale, {
    uz: space.notes_uz,
    ru: space.notes_ru,
    en: space.notes_en,
  });

  const mediaList = space.media ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">{t(`spaceTypes.${space.type}`)}</Badge>
            {space.alcohol_allowed === false ? (
              <Badge variant="outline">
                <Ban className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {t("noAlcoholBadge")}
              </Badge>
            ) : null}
          </div>
          <CardTitle className="font-display text-2xl sm:text-3xl">{name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {mediaList.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {mediaList.map((m, idx) => (
                <div
                  key={m.id}
                  className="relative h-56 w-full overflow-hidden rounded-lg border border-border"
                >
                  <Image
                    src={m.url}
                    alt={`${name} #${idx + 1}`}
                    fill
                    priority={idx === 0}
                    sizes="(max-width: 768px) 100vw, 50vw"
                    className="object-cover"
                  />
                </div>
              ))}
            </div>
          ) : (
            <MediaPlaceholder className="h-56" />
          )}

          {notes ? <p className="text-sm text-muted-foreground">{notes}</p> : null}

          <div className="flex flex-wrap gap-2">
            {space.capacity_min || space.capacity_max ? (
              <Badge variant="secondary">
                <Users className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {space.capacity_min ?? "?"}–{space.capacity_max ?? "?"}{" "}
                {t("guestsUnit")}
              </Badge>
            ) : null}
            {space.tv_inch ? (
              <Badge variant="outline">
                <Tv className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {space.tv_inch}&quot;{space.smart_tv ? " Smart TV" : ""}
              </Badge>
            ) : null}
            {space.air_conditioning === true ? (
              <Badge variant="outline">
                <Snowflake className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {t("filterAc")}
              </Badge>
            ) : null}
            {space.call_button === true ? (
              <Badge variant="outline">
                <Bell className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {t("callButtonBadge")}
              </Badge>
            ) : null}
          </div>

          {space.price_tiyin !== null ? (
            <p className="text-lg font-bold text-primary">
              {formatUzsFromTiyin(space.price_tiyin)}
            </p>
          ) : space.booking_mode === "event_request" ? (
            <p className="text-sm font-medium text-muted-foreground">
              {t("priceNegotiable")}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {space.booking_mode === "event_request" ? (
        <EventRequestForm spaceId={space.id} spaceName={name} />
      ) : space.booking_mode === "info_only" ? (
        <InfoOnlyHallCard
          name={name}
          typeLabel={t(`spaceTypes.${space.type}`)}
          noAlcoholLabel={t("noAlcoholBadge")}
          infoTitle={t("infoOnlyHallTitle")}
          infoDescription={t("infoOnlyHallDesc")}
          phone={venueQuery.data?.phones?.[0]}
          callLabel={t("callToConfirmBtn")}
          capacityLabel={
            space.capacity_max ? `${space.capacity_max} ${t("guestsUnit")}` : null
          }
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              {t("availableSlotsTitle")} ({date})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {availQuery.isLoading ? (
              <LoadingPanel />
            ) : (
              <TimeSlotGrid
                slots={slots}
                selectedId={selectedTime}
                onSelect={(slot) => setSelectedTime(slot.id)}
              />
            )}
            <Button
              size="lg"
              className="w-full sm:w-auto"
              onClick={() => {
                const qp = new URLSearchParams({
                  spaceId: String(space.id),
                  date,
                  guests: String(guests),
                });
                if (selectedTime) qp.set("time", selectedTime);
                router.push(`/bron?${qp.toString()}`);
              }}
            >
              {t("bookThisSpaceBtn")}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function PublicSpaceDetail({
  space,
  initialVenue,
}: {
  space: PublicSpace;
  initialVenue?: VenueSettings | null;
}) {
  return (
    <Suspense fallback={<LoadingPanel />}>
      <SpaceDetailInner space={space} initialVenue={initialVenue} />
    </Suspense>
  );
}
