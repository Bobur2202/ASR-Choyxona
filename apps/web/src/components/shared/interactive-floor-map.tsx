"use client";

import {
  formatUzsFromTiyin,
  pickLocalizedText,
  type PublicSpace,
  type SpaceAvailability,
  type VenueSettings,
} from "@asr/shared";
import { Badge, BottomSheet, Button, Card, CardContent, Chip } from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Maximize2,
  Phone,
  RotateCcw,
  Users,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { InfoOnlyHallCard } from "@/components/shared/info-only-hall-card";
import {
  fetchFloorPlans,
  fetchPublicSpaces,
  fetchSpacesAvailability,
  getApiBaseUrl,
} from "@/lib/api-client";
import {
  DEFAULT_FLOOR_VIEWBOX,
  loadFloorDecor,
  MAP_STATUS_COLORS,
  parseSpaceShape,
  resolveMapSpaceStatus,
  resolveSpaceFloor,
  type FloorDecorElement,
  type MapFilterCriteria,
  type MapSpaceStatus,
} from "@/lib/floor-map";

interface InteractiveFloorMapProps {
  date: string;
  time?: string;
  filters: MapFilterCriteria;
  venue?: VenueSettings;
  onOpenSpaceDetail: (space: SpaceAvailability) => void;
  onBookSpace: (space: SpaceAvailability) => void;
}

interface MapEntry {
  availability: SpaceAvailability;
  publicSpace?: PublicSpace;
  floor: 1 | 2;
  shape: ReturnType<typeof parseSpaceShape>;
  status: MapSpaceStatus;
}

const STATUS_LABELS: Record<MapSpaceStatus, string> = {
  available: "Bo'sh",
  occupied: "Band",
  ineligible: "Mos emas",
};

export function InteractiveFloorMap({
  date,
  time,
  filters,
  venue,
  onOpenSpaceDetail,
  onBookSpace,
}: InteractiveFloorMapProps) {
  const locale = useLocale();
  const t = useTranslations("tmaFlow");
  const queryClient = useQueryClient();

  const [activeFloor, setActiveFloor] = useState<1 | 2>(1);
  const [selectedSpace, setSelectedSpace] = useState<SpaceAvailability | null>(null);
  const [decorItems, setDecorItems] = useState<FloorDecorElement[]>(() =>
    loadFloorDecor(1),
  );

  // Zoom & pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panOriginRef = useRef<{ x: number; y: number; startPanX: number; startPanY: number } | null>(
    null,
  );
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const didDragRef = useRef(false);

  const floorPlansQuery = useQuery({
    queryKey: ["floor-plans"],
    queryFn: fetchFloorPlans,
  });

  const publicSpacesQuery = useQuery({
    queryKey: ["public-spaces-all"],
    queryFn: () => fetchPublicSpaces(),
  });

  const availabilityQuery = useQuery({
    queryKey: ["spaces-availability-map", date, time ?? ""],
    queryFn: () =>
      fetchSpacesAvailability({
        date,
        time: time || undefined,
      }),
  });

  // Update floor decor when floor changes
  useEffect(() => {
    setDecorItems(loadFloorDecor(activeFloor));
    setPan({ x: 0, y: 0 });
    setZoom(1);
  }, [activeFloor]);

  // Live SSE updates when bookings or space status change
  useEffect(() => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") return;
    const es = new EventSource(`${getApiBaseUrl()}/api/v1/stream/menu`);
    const handleRefresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["spaces-availability-map"] });
      void queryClient.invalidateQueries({ queryKey: ["spaces-availability"] });
      void queryClient.invalidateQueries({ queryKey: ["public-spaces-all"] });
    };
    es.addEventListener("space.updated", handleRefresh);
    es.addEventListener("booking.created", handleRefresh);
    es.addEventListener("booking.confirmed", handleRefresh);
    es.addEventListener("booking.cancelled", handleRefresh);
    es.addEventListener("booking.updated", handleRefresh);
    return () => es.close();
  }, [queryClient]);

  const currentFloorPlan = useMemo(
    () => (floorPlansQuery.data ?? []).find((fp) => fp.floor === activeFloor),
    [floorPlansQuery.data, activeFloor],
  );

  const publicByCode = useMemo(() => {
    const map = new Map<string, PublicSpace>();
    for (const sp of publicSpacesQuery.data ?? []) {
      if (sp.is_active) {
        map.set(sp.code, sp);
      }
    }
    return map;
  }, [publicSpacesQuery.data]);

  const floorEntries = useMemo<MapEntry[]>(() => {
    const availList = availabilityQuery.data ?? [];
    const results: MapEntry[] = [];
    let floorIdx = 0;

    for (const avail of availList) {
      const pub = publicByCode.get(avail.code);
      if (pub && !pub.is_active) continue;
      const floor = resolveSpaceFloor({
        code: avail.code,
        floor: avail.floor ?? pub?.floor ?? null,
      });
      if (floor !== activeFloor) continue;

      const shape = parseSpaceShape(pub?.svg_shape ?? null, avail.code, floor, floorIdx);
      floorIdx += 1;
      results.push({
        availability: avail,
        publicSpace: pub,
        floor,
        shape,
        status: resolveMapSpaceStatus(avail, filters),
      });
    }
    return results;
  }, [availabilityQuery.data, publicByCode, activeFloor, filters]);

  const viewBox = currentFloorPlan?.svg_viewbox || DEFAULT_FLOOR_VIEWBOX;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      didDragRef.current = false;
      panOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const p0 = pts[0];
      const p1 = pts[1];
      if (p0 && p1) {
        pinchStartDistRef.current = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        pinchStartZoomRef.current = zoom;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartDistRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const p0 = pts[0];
      const p1 = pts[1];
      if (p0 && p1) {
        const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const nextZoom = Math.min(
          3,
          Math.max(0.7, pinchStartZoomRef.current * (dist / pinchStartDistRef.current)),
        );
        setZoom(Number(nextZoom.toFixed(2)));
        didDragRef.current = true;
      }
      return;
    }

    if (pointersRef.current.size === 1 && panOriginRef.current) {
      const dx = e.clientX - panOriginRef.current.x;
      const dy = e.clientY - panOriginRef.current.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        didDragRef.current = true;
      }
      setPan({
        x: panOriginRef.current.startPanX + dx,
        y: panOriginRef.current.startPanY + dy,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartDistRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      panOriginRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom((prev) => Number(Math.min(3, Math.max(0.7, prev + delta)).toFixed(2)));
  };

  const floor1Title =
    floorPlansQuery.data?.find((f) => f.floor === 1)?.title_uz ?? "1-qavat";
  const floor2Title =
    floorPlansQuery.data?.find((f) => f.floor === 2)?.title_uz ?? "2-qavat";

  const selectedStatus = selectedSpace
    ? resolveMapSpaceStatus(selectedSpace, filters)
    : null;

  return (
    <div className="space-y-4">
      {/* Floor switcher & zoom toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2" role="tablist" aria-label="Qavatlar">
          <Chip
            selected={activeFloor === 1}
            onClick={() => setActiveFloor(1)}
          >
            {floor1Title}
          </Chip>
          <Chip
            selected={activeFloor === 2}
            onClick={() => setActiveFloor(2)}
          >
            {floor2Title}
          </Chip>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Kichiklashtirish"
            onClick={() =>
              setZoom((z) => Number(Math.max(0.7, z - 0.2).toFixed(2)))
            }
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="min-w-[44px] text-center text-xs font-medium">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Kattalashtirish"
            onClick={() =>
              setZoom((z) => Number(Math.min(3, z + 0.2).toFixed(2)))
            }
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Xaritani tiklash"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Color legend */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-emerald-600 bg-emerald-500/30" />
          Bo&apos;sh
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-red-600 bg-red-500/30" />
          Band
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-slate-400 bg-slate-400/30" />
          Mos emas
        </span>
        <span className="ml-auto inline-flex items-center gap-1 text-muted-foreground">
          <Maximize2 className="h-3.5 w-3.5" />
          Pinch-zoom / surish
        </span>
      </div>

      {/* Interactive SVG Map */}
      <Card>
        <CardContent className="p-2 sm:p-3">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className="relative h-[380px] w-full touch-none overflow-hidden rounded-lg border border-border bg-muted/20 sm:h-[480px]"
          >
            <svg
              viewBox={viewBox}
              role="img"
              aria-label={`${activeFloor}-qavat interaktiv xaritasi`}
              className="h-full w-full select-none"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "center center",
              }}
            >
              {/* Optional uploaded floor plan drawing */}
              {currentFloorPlan?.background_url ? (
                <image
                  href={currentFloorPlan.background_url}
                  x="0"
                  y="0"
                  width="1200"
                  height="720"
                  preserveAspectRatio="xMidYMid meet"
                  opacity={0.45}
                />
              ) : (
                <rect
                  x="16"
                  y="16"
                  width="1168"
                  height="688"
                  rx="20"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity={0.2}
                  strokeDasharray="8 6"
                  strokeWidth="2"
                />
              )}

              {/* Decor elements */}
              {decorItems.map((dec) => (
                <g
                  key={dec.id}
                  transform={`translate(${dec.x}, ${dec.y}) rotate(${dec.rotation ?? 0}, ${dec.width / 2}, ${dec.height / 2})`}
                >
                  <rect
                    width={dec.width}
                    height={dec.height}
                    rx="10"
                    fill="rgba(148, 163, 184, 0.14)"
                    stroke="#64748b"
                    strokeDasharray="5 4"
                    strokeWidth="1.5"
                  />
                  <text
                    x={dec.width / 2}
                    y={dec.height / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="14"
                    fontWeight="600"
                    fill="#475569"
                  >
                    {dec.label_uz}
                  </text>
                </g>
              ))}

              {/* Active spaces */}
              {floorEntries.map(({ availability, shape, status }) => {
                const colors = MAP_STATUS_COLORS[status];
                const name =
                  pickLocalizedText(locale, {
                    uz: availability.name_uz,
                    ru: availability.name_ru,
                    en: availability.name_en,
                  }) ?? availability.name_uz;
                const capText =
                  availability.capacity_min && availability.capacity_max
                    ? `${availability.capacity_min}-${availability.capacity_max} kishi`
                    : availability.capacity_max
                      ? `${availability.capacity_max} kishi`
                      : "";

                return (
                  <g
                    key={availability.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${name}, ${STATUS_LABELS[status]}${capText ? `, ${capText}` : ""}`}
                    onClick={() => {
                      if (!didDragRef.current) {
                        setSelectedSpace(availability);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedSpace(availability);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                    transform={`translate(${shape.x}, ${shape.y}) rotate(${shape.rotation}, ${shape.width / 2}, ${shape.height / 2})`}
                  >
                    <rect
                      width={shape.width}
                      height={shape.height}
                      rx="14"
                      fill={colors.fill}
                      stroke={colors.stroke}
                      strokeWidth="2.5"
                    />
                    <text
                      x={shape.width / 2}
                      y={shape.height / 2 - (capText ? 10 : 0)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="16"
                      fontWeight="700"
                      fill={colors.text}
                    >
                      {name}
                    </text>
                    {capText ? (
                      <text
                        x={shape.width / 2}
                        y={shape.height / 2 + 12}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="12"
                        fontWeight="500"
                        fill={colors.text}
                      >
                        {capText}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
          </div>
        </CardContent>
      </Card>

      {/* Keyboard & Screen Reader accessible list alternative */}
      <section
        aria-label={`${activeFloor}-qavat xonalar ro'yxati`}
        className="space-y-2 rounded-lg border border-border bg-card p-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Xonalar ro&apos;yxati (klaviatura va ekran o&apos;quvchi uchun)
          </h3>
          <span className="text-xs text-muted-foreground">
            {floorEntries.length} ta joy
          </span>
        </div>
        <div
          role="list"
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5"
        >
          {floorEntries.map(({ availability, status }) => {
            const name =
              pickLocalizedText(locale, {
                uz: availability.name_uz,
                ru: availability.name_ru,
                en: availability.name_en,
              }) ?? availability.name_uz;

            return (
              <button
                key={availability.id}
                type="button"
                role="listitem"
                onClick={() => setSelectedSpace(availability)}
                className="flex min-h-[44px] flex-col items-start justify-center rounded-md border border-border px-2.5 py-1.5 text-left text-xs transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="font-semibold">{name}</span>
                <span
                  className={
                    status === "available"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : status === "occupied"
                        ? "text-red-700 dark:text-red-400"
                        : "text-muted-foreground"
                  }
                >
                  {STATUS_LABELS[status]}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* BottomSheet on space selection */}
      <BottomSheet
        open={Boolean(selectedSpace)}
        onClose={() => setSelectedSpace(null)}
        title={
          selectedSpace
            ? pickLocalizedText(locale, {
                uz: selectedSpace.name_uz,
                ru: selectedSpace.name_ru,
                en: selectedSpace.name_en,
              }) ?? selectedSpace.name_uz
            : ""
        }
      >
        {selectedSpace ? (
          selectedSpace.booking_mode === "info_only" ? (
            <InfoOnlyHallCard
              name={
                pickLocalizedText(locale, {
                  uz: selectedSpace.name_uz,
                  ru: selectedSpace.name_ru,
                  en: selectedSpace.name_en,
                }) ?? selectedSpace.name_uz
              }
              typeLabel={t(`spaceTypes.${selectedSpace.type}`)}
              noAlcoholLabel={t("noAlcoholBadge")}
              infoTitle={t("infoOnlyHallTitle")}
              infoDescription={t("infoOnlyHallDesc")}
              phone={venue?.phones?.[0]}
              callLabel={t("callToConfirmBtn")}
              capacityLabel={
                selectedSpace.capacity_max
                  ? `${selectedSpace.capacity_max} ${t("guestsUnit")}`
                  : null
              }
            />
          ) : (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                {selectedStatus ? (
                  <Badge
                    variant={
                      selectedStatus === "available"
                        ? "default"
                        : selectedStatus === "occupied"
                          ? "outline"
                          : "secondary"
                    }
                  >
                    {STATUS_LABELS[selectedStatus]}
                  </Badge>
                ) : null}
                {selectedSpace.type === "vip" ? <Badge>VIP</Badge> : null}
                {selectedSpace.capacity_min || selectedSpace.capacity_max ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Users className="h-3.5 w-3.5" />
                    {selectedSpace.capacity_min ?? 1}–{selectedSpace.capacity_max ?? "?"} kishi
                  </span>
                ) : null}
                {selectedSpace.price_tiyin !== null &&
                selectedSpace.price_tiyin !== undefined ? (
                  <span className="font-semibold text-primary">
                    {formatUzsFromTiyin(selectedSpace.price_tiyin)}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const target = selectedSpace;
                    setSelectedSpace(null);
                    onOpenSpaceDetail(target);
                  }}
                >
                  Batafsil
                </Button>

                {selectedSpace.bookable !== false &&
                selectedStatus !== "occupied" &&
                selectedStatus !== "ineligible" ? (
                  <Button
                    type="button"
                    onClick={() => {
                      const target = selectedSpace;
                      setSelectedSpace(null);
                      onBookSpace(target);
                    }}
                  >
                    {selectedSpace.booking_mode === "event_request" ||
                    selectedSpace.requires_event_request
                      ? "Tadbir so'rovi"
                      : "Bron qilish"}
                  </Button>
                ) : venue?.phones?.[0] ? (
                  <a
                    href={`tel:${venue.phones[0]}`}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted"
                  >
                    <Phone className="h-4 w-4" />
                    Qo&apos;ng&apos;iroq qilish
                  </a>
                ) : null}
              </div>
            </div>
          )
        ) : null}
      </BottomSheet>
    </div>
  );
}
