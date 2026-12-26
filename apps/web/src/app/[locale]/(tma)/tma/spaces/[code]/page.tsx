"use client";

import { pickLocalizedText } from "@asr/shared";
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
import { ArrowLeft, Ban, Bell, Snowflake, Tv, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { EventRequestForm } from "@/components/shared/event-request-form";
import { InfoOnlyHallCard } from "@/components/shared/info-only-hall-card";
import { SpaceGallery } from "@/components/shared/space-gallery";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "@/components/shared/state-panels";
import { useRouter } from "@/i18n/navigation";
import {
  fetchPublicSpaces,
  fetchSpacesAvailability,
  fetchVenueSettings,
} from "@/lib/api-client";
import { useTelegram, useTelegramMainButton } from "@/providers/telegram-provider";

function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function TmaSpaceDetailContent() {
  const params = useParams<{ code: string }>();
  const searchParams = useSearchParams();
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("tmaFlow");
  const tCommon = useTranslations("common");
  const { hapticImpact } = useTelegram();

  const date = searchParams.get("date") || todayIso();
  const guests = Number(searchParams.get("guests") || 4);
  const initialTime = searchParams.get("time");
  const [selectedTime, setSelectedTime] = useState<string | null>(initialTime);

  const spacesQuery = useQuery({
    queryKey: ["public-spaces"],
    queryFn: fetchPublicSpaces,
  });

  const availQuery = useQuery({
    queryKey: ["spaces-availability", date, guests],
    queryFn: () => fetchSpacesAvailability({ date, guests }),
  });

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const space = spacesQuery.data?.find((s) => s.code === params.code);
  const availability = availQuery.data?.find((s) => s.code === params.code);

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
        // Pool hall: hide table count, book strictly by guest count
        remainingUnits: isPool ? null : s.remaining_units,
      };
    });
  }, [availability]);

  const handleProceedToBook = useCallback(() => {
    if (!space) return;
    hapticImpact("medium");
    const qp = new URLSearchParams({
      spaceId: String(space.id),
      date,
      guests: String(guests),
    });
    if (selectedTime) qp.set("time", selectedTime);
    router.push(`/tma/book?${qp.toString()}`);
  }, [date, guests, hapticImpact, router, selectedTime, space]);

  useTelegramMainButton({
    text: t("bookThisSpaceBtn"),
    visible: Boolean(
      space &&
        space.booking_mode !== "event_request" &&
        space.booking_mode !== "info_only",
    ),
    onClick: handleProceedToBook,
  });

  if (spacesQuery.isLoading || availQuery.isLoading) {
    return <LoadingPanel />;
  }
  if (spacesQuery.isError) {
    return (
      <ErrorStatePanel
        message={
          spacesQuery.error instanceof Error ? spacesQuery.error.message : undefined
        }
        onRetry={() => void spacesQuery.refetch()}
      />
    );
  }
  if (!space) {
    return <EmptyStatePanel />;
  }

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

  return (
    <div className="space-y-4">
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            hapticImpact("light");
            if (typeof window !== "undefined" && window.history.length > 1) {
              router.back();
            } else {
              router.push("/tma/spaces");
            }
          }}
          className="-ml-2 min-h-[44px] gap-1.5 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t("prevStepBtn")}
        </Button>
      </div>
      <Card>
        <CardHeader className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">{t(`spaceTypes.${space.type}`)}</Badge>
            {space.alcohol_allowed === false ? (
              <Badge variant="outline">
                <Ban className="mr-1 h-3 w-3" aria-hidden="true" />
                {t("noAlcoholBadge")}
              </Badge>
            ) : null}
          </div>
          <CardTitle className="text-xl">{name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <SpaceGallery
            media={space.media ?? []}
            altPrefix={name}
            placeholderTitle={tCommon("mediaPlaceholderTitle")}
            placeholderHint={tCommon("mediaPlaceholderHint")}
          />

          {notes ? (
            <p className="text-sm text-muted-foreground">{notes}</p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {space.capacity_min || space.capacity_max ? (
              <Badge variant="secondary">
                <Users className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {space.capacity_min && space.capacity_max
                  ? `${space.capacity_min}–${space.capacity_max} ${t("guestsUnit")}`
                  : `${space.capacity_max ?? space.capacity_min} ${t("guestsUnit")}`}
              </Badge>
            ) : null}
            {space.tv_inch ? (
              <Badge variant="outline">
                <Tv className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {space.tv_inch}&quot;{space.smart_tv ? " Smart" : ""}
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
        </CardContent>
      </Card>

      {space.booking_mode === "event_request" ? (
        <EventRequestForm spaceId={space.id} spaceName={name} defaultGuests={40} />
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
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("availableSlotsTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <TimeSlotGrid
              slots={slots}
              selectedId={selectedTime}
              onSelect={(slot) => {
                hapticImpact("light");
                setSelectedTime(slot.id);
              }}
            />
            <Button className="w-full" onClick={handleProceedToBook}>
              {t("bookThisSpaceBtn")}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function TmaSpaceDetailPage() {
  return (
    <Suspense fallback={<LoadingPanel />}>
      <TmaSpaceDetailContent />
    </Suspense>
  );
}
