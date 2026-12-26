"use client";

import {
  pickLocalizedText,
  SEATING_STYLES,
  type PublicSpace,
  type SpaceAvailability,
} from "@asr/shared";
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
import { todayTashkentIso } from "@/lib/admin-utils";
import { fetchSpacesAvailability, fetchVenueSettings } from "@/lib/api-client";
import { buildOperatingTimeOptions } from "@/lib/tma-space-helpers";

export function PublicSpacesExplorer({
  initialSpaces,
}: {
  initialSpaces: PublicSpace[];
}) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("tmaFlow");
  const tPublic = useTranslations("public");
  const tCommon = useTranslations("common");

  const [date, setDate] = useState(todayTashkentIso);
  const [time, setTime] = useState("");
  const [guests, setGuests] = useState(4);
  const [seating, setSeating] = useState<string>("all");
  const [vipOnly, setVipOnly] = useState(false);
  const [tvOnly, setTvOnly] = useState(false);
  const [acOnly, setAcOnly] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const timeOptions = useMemo(
    () =>
      buildOperatingTimeOptions(
        venueQuery.data?.work_start,
        venueQuery.data?.work_end,
      ),
    [venueQuery.data?.work_start, venueQuery.data?.work_end],
  );

  const availQuery = useQuery({
    queryKey: [
      "public-spaces-availability",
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

  const mediaMap = useMemo(() => {
    const map = new Map<number, string | null>();
    for (const s of initialSpaces) {
      map.set(s.id, s.media?.[0]?.url ?? null);
    }
    return map;
  }, [initialSpaces]);

  const displayedSpaces: (SpaceAvailability | PublicSpace)[] = useMemo(() => {
    if (availQuery.data) return availQuery.data;
    // Fallback to initial SSR spaces before hydration or if availability endpoint returns nothing yet
    return initialSpaces;
  }, [availQuery.data, initialSpaces]);

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <DatePicker
              value={date}
              onChange={setDate}
              minDate={todayTashkentIso()}
              label={t("dateLabel")}
            />
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="pub-time-filter"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("timeFilterLabel")}
              </label>
              <select
                id="pub-time-filter"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="min-h-[44px] rounded-md border border-border bg-card px-3 text-sm"
              >
                {timeOptions.map((opt) => (
                  <option key={opt || "any"} value={opt}>
                    {opt || t("anyTimeOption")}
                  </option>
                ))}
              </select>
            </div>
            <GuestCounter
              value={guests}
              onChange={setGuests}
              min={1}
              max={80}
              label={t("guestsLabel")}
              unitLabel={t("guestsUnit")}
            />
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <FilterChipGroup
              value={seating}
              onChange={setSeating}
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
            <div className="flex flex-wrap gap-2">
              <Chip selected={vipOnly} onClick={() => setVipOnly((v) => !v)}>
                VIP
              </Chip>
              <Chip selected={tvOnly} onClick={() => setTvOnly((v) => !v)}>
                {t("filterTv")}
              </Chip>
              <Chip selected={acOnly} onClick={() => setAcOnly((v) => !v)}>
                {t("filterAc")}
              </Chip>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-2">
        <Chip selected={viewMode === "list"} onClick={() => setViewMode("list")}>
          Ro&apos;yxat
        </Chip>
        <Chip selected={viewMode === "map"} onClick={() => setViewMode("map")}>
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
          onOpenSpaceDetail={(sp) => router.push(`/joylar/${sp.code}`)}
          onBookSpace={(sp) => {
            if (sp.booking_mode === "event_request" || sp.requires_event_request) {
              router.push("/tadbirlar");
            } else {
              const params = new URLSearchParams({
                space: sp.code,
                date,
                guests: String(guests),
              });
              if (time) params.set("time", time);
              router.push(`/bron?${params.toString()}`);
            }
          }}
        />
      ) : availQuery.isLoading && initialSpaces.length === 0 ? (
        <LoadingPanel />
      ) : availQuery.isError && initialSpaces.length === 0 ? (
        <ErrorStatePanel onRetry={() => void availQuery.refetch()} />
      ) : displayedSpaces.length === 0 ? (
        <EmptyStatePanel
          title={t("spacesEmptyTitle")}
          description={t("spacesEmptyHint")}
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {displayedSpaces.map((sp) => {
            const name =
              pickLocalizedText(locale, {
                uz: sp.name_uz,
                ru: sp.name_ru,
                en: sp.name_en,
              }) ?? sp.name_uz;

            const seatingLabels = sp.seating?.map((s) =>
              s === "stol_stul"
                ? tPublic("seatingStyles.stolStul")
                : s === "xontaxta" || s === "divan"
                  ? tPublic(`seatingStyles.${s}`)
                  : s,
            );
            if (sp.booking_mode === "info_only") {
              return (
                <InfoOnlyHallCard
                  key={sp.id}
                  name={name}
                  typeLabel={t(`spaceTypes.${sp.type}`)}
                  noAlcoholLabel={t("noAlcoholBadge")}
                  infoTitle={t("infoOnlyHallTitle")}
                  infoDescription={t("infoOnlyHallDesc")}
                  phone={venueQuery.data?.phones?.[0]}
                  callLabel={t("callToConfirmBtn")}
                  capacityLabel={
                    sp.capacity_max ? `${sp.capacity_max} ${t("guestsUnit")}` : null
                  }
                />
              );
            }
            const slots = "slots" in sp ? (sp.slots ?? []).filter((sl) => sl.available) : [];

            return (
              <div key={sp.id} className="space-y-2">
                <SpaceCard
                  space={{
                    name,
                    typeLabel: t(`spaceTypes.${sp.type}`),
                    imageUrl: mediaMap.get(sp.id) ?? null,
                    capacityMin: sp.capacity_min,
                    capacityMax: sp.capacity_max,
                    seatingLabels,
                    tvInch: sp.tv_inch,
                    smartTv: sp.smart_tv,
                    airConditioning: sp.air_conditioning,
                    callButton: sp.call_button,
                    priceTiyin: sp.price_tiyin,
                  }}
                  mediaTitle={tCommon("mediaPlaceholderTitle")}
                  mediaHint={tCommon("mediaPlaceholderHint")}
                  capacityUnit={t("guestsUnit")}
                  onRequestLabel={
                    sp.price_tiyin === null ? "" : t("priceNegotiable")
                  }
                  actionLabel={
                    sp.booking_mode === "event_request"
                      ? t("ctaEventRequest")
                      : t("viewAndBook")
                  }
                  onSelect={() => {
                    const qp = new URLSearchParams({
                      date,
                      guests: String(guests),
                    });
                    router.push(`/joylar/${sp.code}?${qp.toString()}`);
                  }}
                />
                {slots.length > 0 ? (
                  <div className="flex flex-wrap gap-1 px-1">
                    {slots.slice(0, 4).map((slot) => (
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
