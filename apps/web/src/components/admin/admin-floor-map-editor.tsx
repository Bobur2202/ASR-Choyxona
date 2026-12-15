"use client";

import type { AdminSpace } from "@asr/shared";
import { Badge, Button, Card, CardContent, Chip, useToast } from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  RotateCw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  fetchFloorPlans,
  updateAdminSpace,
  upsertFloorPlan,
} from "@/lib/api-client";
import {
  DEFAULT_FLOOR_VIEWBOX,
  getDefaultSpaceShape,
  loadFloorDecor,
  parseSpaceShape,
  resolveSpaceFloor,
  saveFloorDecor,
  type FloorDecorElement,
  type FloorDecorKind,
  type SpaceSvgShape,
} from "@/lib/floor-map";
import { uploadMediaWithPresign } from "@/lib/media-upload";

interface AdminFloorMapEditorProps {
  spaces: AdminSpace[];
  accessToken: string;
}

const DECOR_PRESETS: { kind: FloorDecorKind; label: string }[] = [
  { kind: "entrance", label: "Kirish" },
  { kind: "courtyard", label: "Hovli" },
  { kind: "fountain", label: "Favvora" },
  { kind: "stairs", label: "Zina" },
];

export function AdminFloorMapEditor({
  spaces,
  accessToken,
}: AdminFloorMapEditorProps) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [activeFloor, setActiveFloor] = useState<1 | 2>(1);
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null);
  const [selectedDecorId, setSelectedDecorId] = useState<string | null>(null);
  const [draftShapes, setDraftShapes] = useState<Record<number, SpaceSvgShape>>({});
  const [decorItems, setDecorItems] = useState<FloorDecorElement[]>(() =>
    loadFloorDecor(1),
  );
  const [savingId, setSavingId] = useState<number | null>(null);
  const [uploadingBg, setUploadingBg] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    target: "space" | "decor";
    mode: "move" | "resize";
    id: number | string;
    startSvgX: number;
    startSvgY: number;
    orig: { x: number; y: number; width: number; height: number };
  } | null>(null);

  const floorPlansQuery = useQuery({
    queryKey: ["floor-plans"],
    queryFn: fetchFloorPlans,
  });

  const currentFloorPlan = useMemo(
    () => (floorPlansQuery.data ?? []).find((fp) => fp.floor === activeFloor),
    [floorPlansQuery.data, activeFloor],
  );

  const floorSpaces = useMemo(
    () =>
      spaces.filter(
        (sp) =>
          sp.is_active &&
          resolveSpaceFloor({ code: sp.code, floor: sp.floor }) === activeFloor,
      ),
    [spaces, activeFloor],
  );

  // Sync draftShapes for active floor spaces
  useEffect(() => {
    setDraftShapes((prev) => {
      const next = { ...prev };
      floorSpaces.forEach((sp, idx) => {
        if (!next[sp.id]) {
          next[sp.id] = parseSpaceShape(sp.svg_shape, sp.code, activeFloor, idx);
        }
      });
      return next;
    });
  }, [floorSpaces, activeFloor]);

  // Load decor items when floor changes
  useEffect(() => {
    setDecorItems(loadFloorDecor(activeFloor));
    setSelectedSpaceId(null);
    setSelectedDecorId(null);
  }, [activeFloor]);

  const toSvgCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const scaleX = 1200 / Math.max(1, rect.width);
    const scaleY = 720 / Math.max(1, rect.height);
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    const dx = Math.round(pt.x - drag.startSvgX);
    const dy = Math.round(pt.y - drag.startSvgY);

    if (drag.target === "space" && typeof drag.id === "number") {
      const spaceId = drag.id;
      setDraftShapes((prev) => {
        const current = prev[spaceId];
        if (!current) return prev;
        if (drag.mode === "move") {
          return {
            ...prev,
            [spaceId]: {
              ...current,
              x: Math.max(0, Math.min(1150, drag.orig.x + dx)),
              y: Math.max(0, Math.min(680, drag.orig.y + dy)),
            },
          };
        }
        return {
          ...prev,
          [spaceId]: {
            ...current,
            width: Math.max(40, drag.orig.width + dx),
            height: Math.max(40, drag.orig.height + dy),
          },
        };
      });
    } else if (drag.target === "decor" && typeof drag.id === "string") {
      const decorId = drag.id;
      setDecorItems((prev) => {
        const next = prev.map((item) => {
          if (item.id !== decorId) return item;
          if (drag.mode === "move") {
            return {
              ...item,
              x: Math.max(0, Math.min(1150, drag.orig.x + dx)),
              y: Math.max(0, Math.min(680, drag.orig.y + dy)),
            };
          }
          return {
            ...item,
            width: Math.max(40, drag.orig.width + dx),
            height: Math.max(30, drag.orig.height + dy),
          };
        });
        saveFloorDecor(activeFloor, next);
        return next;
      });
    }
  };

  const handleSvgPointerUp = () => {
    dragRef.current = null;
  };

  const handleSaveSpaceShape = async (space: AdminSpace) => {
    const shape =
      draftShapes[space.id] ?? getDefaultSpaceShape(space.code, activeFloor, 0);
    setSavingId(space.id);
    try {
      await updateAdminSpace(
        space.id,
        {
          svg_shape: {
            x: Math.round(shape.x),
            y: Math.round(shape.y),
            width: Math.round(shape.width),
            height: Math.round(shape.height),
            rotation: Math.round(shape.rotation),
          },
        },
        accessToken,
      );
      await queryClient.invalidateQueries({ queryKey: ["admin-spaces"] });
      await queryClient.invalidateQueries({ queryKey: ["public-spaces-all"] });
      pushToast({ title: `${space.name_uz} saqlandi`, variant: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Saqlashda xatolik",
        variant: "error",
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleUploadBackground = async (file: File | undefined) => {
    if (!file) return;
    setUploadingBg(true);
    try {
      const uploaded = await uploadMediaWithPresign({
        file,
        entityType: "space",
        token: accessToken,
      });
      await upsertFloorPlan(
        activeFloor,
        {
          title_uz: currentFloorPlan?.title_uz ?? `${activeFloor}-qavat`,
          title_ru: currentFloorPlan?.title_ru ?? undefined,
          title_en: currentFloorPlan?.title_en ?? undefined,
          background_url: uploaded.publicUrl,
          svg_viewbox: currentFloorPlan?.svg_viewbox ?? DEFAULT_FLOOR_VIEWBOX,
        },
        accessToken,
      );
      await queryClient.invalidateQueries({ queryKey: ["floor-plans"] });
      pushToast({ title: "Fon chizmasi yuklandi", variant: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Yuklashda xatolik",
        variant: "error",
      });
    } finally {
      setUploadingBg(false);
    }
  };

  const handleAddDecor = (kind: FloorDecorKind, label: string) => {
    const nextItem: FloorDecorElement = {
      id: `decor-${kind}-${Date.now()}`,
      kind,
      label_uz: label,
      x: 500,
      y: 300,
      width: 150,
      height: 60,
      rotation: 0,
    };
    const next = [...decorItems, nextItem];
    setDecorItems(next);
    saveFloorDecor(activeFloor, next);
    setSelectedDecorId(nextItem.id);
    setSelectedSpaceId(null);
  };

  const handleDeleteDecor = (id: string) => {
    const next = decorItems.filter((item) => item.id !== id);
    setDecorItems(next);
    saveFloorDecor(activeFloor, next);
    if (selectedDecorId === id) setSelectedDecorId(null);
  };

  const selectedSpace = floorSpaces.find((s) => s.id === selectedSpaceId) ?? null;
  const selectedSpaceShape = selectedSpace
    ? draftShapes[selectedSpace.id] ??
      parseSpaceShape(selectedSpace.svg_shape, selectedSpace.code, activeFloor, 0)
    : null;

  return (
    <div className="space-y-4">
      {/* Toolbar: floor switcher + background upload + decor buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Chip selected={activeFloor === 1} onClick={() => setActiveFloor(1)}>
            1-qavat
          </Chip>
          <Chip selected={activeFloor === 2} onClick={() => setActiveFloor(2)}>
            2-qavat
          </Chip>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted">
            <Upload className="h-3.5 w-3.5" />
            {uploadingBg ? "Yuklanmoqda..." : "Fon chizma yuklash"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploadingBg}
              onChange={(e) => void handleUploadBackground(e.target.files?.[0])}
            />
          </label>
          {DECOR_PRESETS.map((preset) => (
            <Button
              key={preset.kind}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleAddDecor(preset.kind, preset.label)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              {preset.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
        {/* Interactive SVG Editor Canvas */}
        <Card>
          <CardContent className="p-2 sm:p-3">
            <svg
              ref={svgRef}
              viewBox={currentFloorPlan?.svg_viewbox || DEFAULT_FLOOR_VIEWBOX}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerLeave={handleSvgPointerUp}
              className="h-[460px] w-full touch-none select-none rounded-lg border border-border bg-muted/20"
            >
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
              ) : null}

              {/* Decor elements */}
              {decorItems.map((dec) => {
                const isSel = selectedDecorId === dec.id;
                return (
                  <g
                    key={dec.id}
                    transform={`translate(${dec.x}, ${dec.y})`}
                    className="cursor-move"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const pt = toSvgCoords(e.clientX, e.clientY);
                      setSelectedDecorId(dec.id);
                      setSelectedSpaceId(null);
                      dragRef.current = {
                        target: "decor",
                        mode: "move",
                        id: dec.id,
                        startSvgX: pt.x,
                        startSvgY: pt.y,
                        orig: {
                          x: dec.x,
                          y: dec.y,
                          width: dec.width,
                          height: dec.height,
                        },
                      };
                    }}
                  >
                    <rect
                      width={dec.width}
                      height={dec.height}
                      rx="8"
                      fill="rgba(148, 163, 184, 0.2)"
                      stroke={isSel ? "#0f766e" : "#64748b"}
                      strokeDasharray="5 4"
                      strokeWidth={isSel ? 2.5 : 1.5}
                    />
                    <text
                      x={dec.width / 2}
                      y={dec.height / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="14"
                      fontWeight="600"
                      fill="#334155"
                    >
                      {dec.label_uz}
                    </text>
                  </g>
                );
              })}

              {/* Editable Space shapes */}
              {floorSpaces.map((sp, idx) => {
                const shape =
                  draftShapes[sp.id] ??
                  parseSpaceShape(sp.svg_shape, sp.code, activeFloor, idx);
                const isSel = selectedSpaceId === sp.id;
                return (
                  <g
                    key={sp.id}
                    transform={`translate(${shape.x}, ${shape.y}) rotate(${shape.rotation}, ${shape.width / 2}, ${shape.height / 2})`}
                    className="cursor-move"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const pt = toSvgCoords(e.clientX, e.clientY);
                      setSelectedSpaceId(sp.id);
                      setSelectedDecorId(null);
                      dragRef.current = {
                        target: "space",
                        mode: "move",
                        id: sp.id,
                        startSvgX: pt.x,
                        startSvgY: pt.y,
                        orig: { ...shape },
                      };
                    }}
                  >
                    <rect
                      width={shape.width}
                      height={shape.height}
                      rx="12"
                      fill={
                        sp.svg_shape
                          ? "rgba(16, 185, 129, 0.2)"
                          : "rgba(217, 119, 6, 0.2)"
                      }
                      stroke={isSel ? "#0f172a" : "#059669"}
                      strokeWidth={isSel ? 3 : 2}
                    />
                    <text
                      x={shape.width / 2}
                      y={shape.height / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="14"
                      fontWeight="700"
                      fill="#064e3b"
                    >
                      {sp.name_uz}
                    </text>
                    {/* Resize handle bottom-right */}
                    <rect
                      x={shape.width - 14}
                      y={shape.height - 14}
                      width="14"
                      height="14"
                      rx="3"
                      fill="#0f766e"
                      className="cursor-nwse-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = toSvgCoords(e.clientX, e.clientY);
                        setSelectedSpaceId(sp.id);
                        dragRef.current = {
                          target: "space",
                          mode: "resize",
                          id: sp.id,
                          startSvgX: pt.x,
                          startSvgY: pt.y,
                          orig: { ...shape },
                        };
                      }}
                    />
                  </g>
                );
              })}
            </svg>
          </CardContent>
        </Card>

        {/* Inspector Sidebar */}
        <Card>
          <CardContent className="space-y-3 pt-4 text-xs">
            {selectedSpace && selectedSpaceShape ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">
                    {selectedSpace.name_uz}
                  </span>
                  <Badge variant={selectedSpace.svg_shape ? "default" : "secondary"}>
                    {selectedSpace.svg_shape ? "Saqlangan" : "Qoralama"}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span>X</span>
                    <input
                      type="number"
                      value={selectedSpaceShape.x}
                      onChange={(e) =>
                        setDraftShapes((prev) => ({
                          ...prev,
                          [selectedSpace.id]: {
                            ...selectedSpaceShape,
                            x: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="min-h-[36px] w-full rounded border border-border bg-background px-2"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Y</span>
                    <input
                      type="number"
                      value={selectedSpaceShape.y}
                      onChange={(e) =>
                        setDraftShapes((prev) => ({
                          ...prev,
                          [selectedSpace.id]: {
                            ...selectedSpaceShape,
                            y: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="min-h-[36px] w-full rounded border border-border bg-background px-2"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Kenglik</span>
                    <input
                      type="number"
                      value={selectedSpaceShape.width}
                      onChange={(e) =>
                        setDraftShapes((prev) => ({
                          ...prev,
                          [selectedSpace.id]: {
                            ...selectedSpaceShape,
                            width: Math.max(40, Number(e.target.value) || 40),
                          },
                        }))
                      }
                      className="min-h-[36px] w-full rounded border border-border bg-background px-2"
                    />
                  </label>
                  <label className="space-y-1">
                    <span>Balandlik</span>
                    <input
                      type="number"
                      value={selectedSpaceShape.height}
                      onChange={(e) =>
                        setDraftShapes((prev) => ({
                          ...prev,
                          [selectedSpace.id]: {
                            ...selectedSpaceShape,
                            height: Math.max(40, Number(e.target.value) || 40),
                          },
                        }))
                      }
                      className="min-h-[36px] w-full rounded border border-border bg-background px-2"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span>Burish ({selectedSpaceShape.rotation}°)</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setDraftShapes((prev) => ({
                          ...prev,
                          [selectedSpace.id]: {
                            ...selectedSpaceShape,
                            rotation: (selectedSpaceShape.rotation + 15) % 360,
                          },
                        }))
                      }
                    >
                      <RotateCw className="mr-1 h-3.5 w-3.5" />
                      +15°
                    </Button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={345}
                    step={5}
                    value={selectedSpaceShape.rotation}
                    onChange={(e) =>
                      setDraftShapes((prev) => ({
                        ...prev,
                        [selectedSpace.id]: {
                          ...selectedSpaceShape,
                          rotation: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full"
                  />
                </div>

                <Button
                  type="button"
                  className="w-full"
                  disabled={savingId === selectedSpace.id}
                  onClick={() => void handleSaveSpaceShape(selectedSpace)}
                >
                  <Save className="mr-1.5 h-4 w-4" />
                  {savingId === selectedSpace.id
                    ? "Saqlanmoqda..."
                    : "svg_shape ga saqlash"}
                </Button>
              </div>
            ) : selectedDecorId ? (
              <div className="space-y-2">
                <p className="font-semibold">Dekor elementi</p>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => handleDeleteDecor(selectedDecorId)}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Dekorni o&apos;chirish
                </Button>
              </div>
            ) : (
              <p className="text-muted-foreground">
                Xaritadagi joyni surish, o&apos;ng pastki burchagidan o&apos;lchamini
                o&apos;zgartirish yoki burish uchun ustiga bosing.
              </p>
            )}

            <div className="border-t border-border pt-3">
              <p className="mb-2 font-semibold">
                {activeFloor}-qavat faol joylari ({floorSpaces.length})
              </p>
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {floorSpaces.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => {
                      setSelectedSpaceId(sp.id);
                      setSelectedDecorId(null);
                    }}
                    className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left ${
                      selectedSpaceId === sp.id
                        ? "bg-primary/10 font-semibold text-primary"
                        : "hover:bg-muted"
                    }`}
                  >
                    <span className="truncate">{sp.name_uz}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {sp.svg_shape ? "OK" : "Yangi"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
