"use client";

import { pickLocalizedText, SEATING_STYLES, type SpaceAvailability } from "@asr/shared";
import {
  Badge,
  Card,
  CardContent,
  Chip,
  DatePicker,
  FilterChipGroup,
  GuestCounter,
  SpaceCard,
} from "@asr/ui";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { InfoOnlyHallCard } from "@/components/shared/info-only-hall-card";
import { InteractiveFloorMap } from "@/components/shared/interactive-floor-map";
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
import { buildOperatingTimeOptions } from "@/lib/tma-space-helpers";
import { useTelegram } from "@/providers/telegram-provider";

function formatDateTodayTashkent(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export default function TmaSpacesPage() {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("tmaFlow");
  const tCommon = useTranslations("common");
  const tPublic = useTranslations("public");
  const { hapticImpact } = useTelegram();

  const [date, setDate] = useState(formatDateTodayTashkent);
  const [time, setTime] = useState("");
  const [guests, setGuests] = useState(4);
  const [seating, setSeating] = useState<string>("all");
  const [vipOnly, setVipOnly] = useState(false);
  const [tvOnly, setTvOnly] = useState(false);
  const [acOnly, setAcOnly] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  const availQuery = useQuery({
    queryKey: [
      "spaces-availability",
      date,
      time,
      guests,
      seating,
      vipOnly,
      tvOnly,
      acOnly,
    ],
    queryFn: () =>
      fetchSpacesAvailability({
        date,
        time: time || undefined,
        guests,
        seating: seating === "all" ? undefined : seating,
        vip: vipOnly || undefined,
        tv: tvOnly || undefined,
        ac: acOnly || undefined,
      }),
  });

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const publicSpacesQuery = useQuery({
    queryKey: ["public-spaces-all"],
    queryFn: fetchPublicSpaces,
  });

  const spaceImageByCode = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const sp of publicSpacesQuery.data ?? []) {
      map.set(sp.code, sp.media?.[0]?.url ?? null);
    }
    return map;
  }, [publicSpacesQuery.data]);

  const timeOptions = useMemo(
    () =>
      buildOperatingTimeOptions(
        venueQuery.data?.work_start,
        venueQuery.data?.work_end,
      ),
    [venueQuery.data?.work_start, venueQuery.data?.work_end],
  );

  const handleOpenSpace = (space: SpaceAvailability) => {
    hapticImpact("light");
    const params = new URLSearchParams({ date, guests: String(guests) });
    if (time) params.set("time", time);
    router.push(`/tma/spaces/${space.code}?${params.toString()}`);
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card>
        <CardContent className="space-y-4 pt-4">
          <DatePicker
            value={date}
            onChange={setDate}
            locale={locale}
            minDate={formatDateTodayTashkent()}
            label={t("dateLabel")}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                {t("timeFilterLabel")}
              </label>
              <select
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
              >
                <option value="">{t("anyTimeOption")}</option>
                {timeOptions.filter(Boolean).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <GuestCounter
            value={guests}
            onChange={setGuests}
            min={1}
            max={80}
            label={t("guestsLabel")}
            unitLabel={t("guestsUnit")}
          />

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              {tPublic("seatingTitle")}
            </p>
            <FilterChipGroup
              value={seating}
              onChange={(val) => {
                hapticImpact("light");
                setSeating(val);
              }}
              options={[
                { value: "all", label: t("filterAll") },
                ...SEATING_STYLES.map((style) => ({
                  value: style,
                  label:
                    style === "stol_stul"
                      ? tPublic("seatingStyles.stolStul")
                      : tPublic(`seatingStyles.${style}`),
                })),
              ]}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Chip
              selected={vipOnly}
              onClick={() => {
                hapticImpact("light");
                setVipOnly((v) => !v);
              }}
            >
              VIP
            </Chip>
            <Chip
              selected={tvOnly}
              onClick={() => {
                hapticImpact("light");
                setTvOnly((v) => !v);
              }}
            >
              {t("filterTv")}
            </Chip>
            <Chip
              selected={acOnly}
              onClick={() => {
                hapticImpact("light");
                setAcOnly((v) => !v);
              }}
            >
              {t("filterAc")}
            </Chip>
          </div>
        </CardContent>
      </Card>

      {/* View mode switcher: List vs Interactive Floor Map */}
      <div className="flex items-center gap-2">
        <Chip
          selected={viewMode === "list"}
          onClick={() => {
            hapticImpact("light");
            setViewMode("list");
          }}
        >
          Ro&apos;yxat
        </Chip>
        <Chip
          selected={viewMode === "map"}
          onClick={() => {
            hapticImpact("light");
            setViewMode("map");
          }}
        >
          Xarita
        </Chip>
      </div>

      {viewMode === "map" ? (
        <InteractiveFloorMap
          date={date}
          time={time || undefined}
          filters={{
            guests,
            seating,
            vip: vipOnly,
            tv: tvOnly,
            ac: acOnly,
          }}
          venue={venueQuery.data}
          onOpenSpaceDetail={handleOpenSpace}
          onBookSpace={(sp) => {
            if (sp.booking_mode === "event_request" || sp.requires_event_request) {
              router.push("/tma/events");
            } else {
              const params = new URLSearchParams({
                space: sp.code,
                date,
                guests: String(guests),
              });
              if (time) params.set("time", time);
              router.push(`/tma/book?${params.toString()}`);
            }
          }}
        />
      ) : availQuery.isLoading ? (
        <LoadingPanel />
      ) : availQuery.isError ? (
        <ErrorStatePanel
          message={
            availQuery.error instanceof Error
              ? availQuery.error.message
              : undefined
          }
          onRetry={() => void availQuery.refetch()}
        />
      ) : !availQuery.data || availQuery.data.length === 0 ? (
        <EmptyStatePanel
          title={t("spacesEmptyTitle")}
          description={t("spacesEmptyHint")}
        />
      ) : (
        <div className="space-y-4">
          {availQuery.data.map((space) => {
            const name =
              pickLocalizedText(locale, {
                uz: space.name_uz,
                ru: space.name_ru,
                en: space.name_en,
              }) ?? space.name_uz;

            const isInfoOnly =
              space.booking_mode === "info_only" || space.bookable === false;
            if (isInfoOnly && space.booking_mode === "info_only") {
              const capacityText = space.capacity_max
                ? `${space.capacity_max} ${t("guestsUnit")}`
                : null;
              return (
                <InfoOnlyHallCard
                  key={space.id}
                  name={name}
                  typeLabel={t(`spaceTypes.${space.type}`)}
                  noAlcoholLabel={t("noAlcoholBadge")}
                  infoTitle={t("infoOnlyHallTitle")}
                  infoDescription={t("infoOnlyHallDesc")}
                  phone={venueQuery.data?.phones?.[0]}
                  callLabel={t("callToConfirmBtn")}
                  capacityLabel={capacityText}
                />
              );
            }

            const availableSlots = (space.slots ?? []).filter((s) => s.available);
            const seatingLabels = space.seating?.map((s) =>
              s === "stol_stul"
                ? tPublic("seatingStyles.stolStul")
                : s === "xontaxta" || s === "divan"
                  ? tPublic(`seatingStyles.${s}`)
                  : s,
            );

            return (
              <div key={space.id} className="space-y-2">
                <SpaceCard
                  space={{
                    name,
                    typeLabel: t(`spaceTypes.${space.type}`),
                    imageUrl: spaceImageByCode.get(space.code) ?? null,
                    capacityMin: space.capacity_min,
                    capacityMax: space.capacity_max,
                    seatingLabels,
                    tvInch: space.tv_inch,
                    smartTv: space.smart_tv,
                    airConditioning: space.air_conditioning,
                    callButton: space.call_button,
                    priceTiyin: space.price_tiyin,
                  }}
                  mediaTitle={tCommon("mediaPlaceholderTitle")}
                  mediaHint={tCommon("mediaPlaceholderHint")}
                  capacityUnit={t("guestsUnit")}
                  onRequestLabel={
                    space.price_tiyin === null ? "" : t("priceNegotiable")
                  }
                  actionLabel={
                    space.booking_mode === "event_request"
                      ? t("ctaEventRequest")
                      : t("viewAndBook")
                  }
                  onSelect={() => handleOpenSpace(space)}
                />
                {availableSlots.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    {availableSlots.slice(0, 5).map((slot) => (
                      <Badge key={slot.start_at} variant="outline">
                        {new Date(slot.start_at).toLocaleTimeString("en-GB", {
                          timeZone: "Asia/Tashkent",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
