"use client";

import {
  formatUzsFromTiyin,
  SEATING_STYLES,
  TIYIN_PER_UZS,
  type AdminMenuItem,
  type AdminSpace,
} from "@asr/shared";
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  CardContent,
  Chip,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  Power,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { AdminFloorMapEditor } from "@/components/admin/admin-floor-map-editor";
import { ErrorStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import { todayTashkentIso } from "@/lib/admin-utils";
import {
  attachSpaceMedia,
  createSpaceUnit,
  deleteSpaceMedia,
  deleteSpaceUnit,
  fetchAdminMenu,
  fetchAdminSpaces,
  fetchSpaceUnits,
  toggleMenuItemStock,
  updateAdminMenuItem,
  updateAdminMenuVariant,
  updateAdminSpace,
  updateSpaceUnit,
} from "@/lib/api-client";
import { downloadCsvFile } from "@/lib/csv-export";
import { uploadMediaWithPresign } from "@/lib/media-upload";
import { useAuth } from "@/providers/auth-provider";

export default function AdminContentPage() {
  const t = useTranslations("ops");
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { accessToken } = useAuth();

  const [tab, setTab] = useState<"spaces" | "menu" | "map">("spaces");
  const [spaceFilter, setSpaceFilter] = useState<"all" | "pending" | "active">("all");
  const [spaceSearch, setSpaceSearch] = useState("");
  const [editingSpace, setEditingSpace] = useState<AdminSpace | null>(null);

  // Space editor fields
  const [spNameUz, setSpNameUz] = useState("");
  const [spCapMin, setSpCapMin] = useState("");
  const [spCapMax, setSpCapMax] = useState("");
  const [spPriceSum, setSpPriceSum] = useState("");
  const [spTvInch, setSpTvInch] = useState("");
  const [spAc, setSpAc] = useState(true);
  const [spCallBtn, setSpCallBtn] = useState(true);
  const [spSeating, setSpSeating] = useState<string[]>([]);
  const [spNotesUz, setSpNotesUz] = useState("");
  const [spActive, setSpActive] = useState(true);
  const [spFloor, setSpFloor] = useState<"" | "1" | "2">("");
  const [spBookingMode, setSpBookingMode] = useState<AdminSpace["booking_mode"]>("exclusive");
  const [newUnitLabel, setNewUnitLabel] = useState("");
  const [newUnitSeats, setNewUnitSeats] = useState("4");
  const [newUnitActive, setNewUnitActive] = useState(true);
  const [unitSaving, setUnitSaving] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Menu state
  const [menuSearch, setMenuSearch] = useState("");
  const [menuFilter, setMenuFilter] = useState<"all" | "stoplist" | "review">("all");
  const [editingItem, setEditingItem] = useState<
    (AdminMenuItem & { variants: { id: number; label: string; price_tiyin: number }[] }) | null
  >(null);
  const [itemPriceSum, setItemPriceSum] = useState("");
  const [itemPriceOnRequest, setItemPriceOnRequest] = useState(false);
  const [itemPreorder, setItemPreorder] = useState(false);
  const [variantPricesSum, setVariantPricesSum] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  const spacesQuery = useQuery({
    queryKey: ["admin-spaces"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAdminSpaces(accessToken!),
  });

  const menuQuery = useQuery({
    queryKey: ["admin-menu"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAdminMenu(accessToken!),
  });

  const spaceUnitsQuery = useQuery({
    queryKey: ["admin-space-units", editingSpace?.id],
    enabled: Boolean(accessToken && editingSpace),
    queryFn: () => fetchSpaceUnits(editingSpace!.id, accessToken!),
  });
  const spaceUnits = spaceUnitsQuery.data ?? [];

  const openSpaceEditor = (sp: AdminSpace) => {
    setEditingSpace(sp);
    setSpNameUz(sp.name_uz);
    setSpCapMin(sp.capacity_min ? String(sp.capacity_min) : "");
    setSpCapMax(sp.capacity_max ? String(sp.capacity_max) : "");
    setSpPriceSum(
      sp.price_tiyin !== null && sp.price_tiyin !== undefined
        ? String(Math.trunc(sp.price_tiyin / TIYIN_PER_UZS))
        : "",
    );
    setSpTvInch(sp.tv_inch ? String(sp.tv_inch) : "");
    setSpAc(Boolean(sp.air_conditioning));
    setSpCallBtn(Boolean(sp.call_button));
    setSpSeating(sp.seating ?? []);
    setSpNotesUz(sp.notes_uz ?? "");
    setSpActive(sp.is_active);
    setSpFloor(sp.floor === 1 ? "1" : sp.floor === 2 ? "2" : "");
    setSpBookingMode(sp.booking_mode);
    setNewUnitLabel("");
    setNewUnitSeats("4");
    setNewUnitActive(true);
  };

  const handleSaveSpace = async (clearPendingAndActivate: boolean) => {
    if (!editingSpace || !accessToken) return;
    if (spBookingMode === "pool" && spaceUnits.length === 0) {
      pushToast({
        title: "pool rejimi uchun kamida 1 ta stol (space_unit) qo'shing",
        variant: "error",
      });
      return;
    }
    setSaving(true);
    try {
      await updateAdminSpace(
        editingSpace.id,
        {
          name_uz: spNameUz.trim() || editingSpace.name_uz,
          capacity_min: spCapMin ? Number(spCapMin) : undefined,
          capacity_max: spCapMax ? Number(spCapMax) : undefined,
          price_tiyin: spPriceSum ? Math.round(Number(spPriceSum) * TIYIN_PER_UZS) : undefined,
          tv_inch: spTvInch ? Number(spTvInch) : undefined,
          air_conditioning: spAc,
          call_button: spCallBtn,
          seating: spSeating,
          notes_uz: spNotesUz.trim() || undefined,
          floor: spFloor === "1" ? 1 : spFloor === "2" ? 2 : null,
          booking_mode: spBookingMode,
          is_active: clearPendingAndActivate ? true : spActive,
          details_pending: clearPendingAndActivate ? false : editingSpace.details_pending,
        },
        accessToken,
      );
      pushToast({ title: t("savedSuccess"), variant: "success" });
      setEditingSpace(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-spaces"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateUnit = async () => {
    if (!editingSpace || !accessToken || !newUnitLabel.trim()) return;
    setUnitSaving(true);
    try {
      await createSpaceUnit(
        editingSpace.id,
        {
          label: newUnitLabel.trim(),
          seats: Math.max(1, Number(newUnitSeats) || 4),
          is_active: newUnitActive,
        },
        accessToken,
      );
      setNewUnitLabel("");
      setNewUnitSeats("4");
      setNewUnitActive(true);
      await queryClient.invalidateQueries({ queryKey: ["admin-space-units", editingSpace.id] });
      pushToast({ title: t("savedSuccess"), variant: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setUnitSaving(false);
    }
  };

  const handleToggleUnitActive = async (unitId: number, currentActive: boolean) => {
    if (!editingSpace || !accessToken) return;
    setUnitSaving(true);
    try {
      await updateSpaceUnit(
        editingSpace.id,
        unitId,
        { is_active: !currentActive },
        accessToken,
      );
      await queryClient.invalidateQueries({ queryKey: ["admin-space-units", editingSpace.id] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setUnitSaving(false);
    }
  };

  const handleDeleteUnit = async (unitId: number) => {
    if (!editingSpace || !accessToken) return;
    setUnitSaving(true);
    try {
      await deleteSpaceUnit(editingSpace.id, unitId, accessToken);
      await queryClient.invalidateQueries({ queryKey: ["admin-space-units", editingSpace.id] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setUnitSaving(false);
    }
  };

  const handleSpaceFileUpload = async (file: File | undefined) => {
    if (!file || !editingSpace || !accessToken) return;
    setUploadingMedia(true);
    try {
      const uploaded = await uploadMediaWithPresign({
        file,
        entityType: "space",
        token: accessToken,
      });
      await attachSpaceMedia(
        editingSpace.id,
        {
          type: uploaded.mediaType,
          url: uploaded.publicUrl,
          sort_order: editingSpace.media?.length ?? 0,
        },
        accessToken,
      );
      pushToast({ title: t("mediaUploadedToast"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-spaces"] });
      const fresh = (await fetchAdminSpaces(accessToken)).find(
        (s) => s.id === editingSpace.id,
      );
      if (fresh) setEditingSpace(fresh);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleDeleteMedia = async (spaceId: number, mediaId: number) => {
    if (!accessToken) return;
    try {
      await deleteSpaceMedia(spaceId, mediaId, accessToken);
      await queryClient.invalidateQueries({ queryKey: ["admin-spaces"] });
      const fresh = (await fetchAdminSpaces(accessToken)).find((s) => s.id === spaceId);
      if (fresh) setEditingSpace(fresh);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const handleToggleStock = async (item: AdminMenuItem) => {
    if (!accessToken) return;
    try {
      await toggleMenuItemStock(item.id, !item.in_stock, accessToken);
      pushToast({
        title: !item.in_stock ? t("stockRestoredToast") : t("stockStoppedToast"),
        variant: !item.in_stock ? "success" : "info",
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-menu"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const handleApproveReview = async (item: AdminMenuItem) => {
    if (!accessToken) return;
    try {
      await updateAdminMenuItem(item.id, { needs_review: false }, accessToken);
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-menu"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const openMenuEditor = (
    item: AdminMenuItem & { variants: { id: number; label: string; price_tiyin: number }[] },
  ) => {
    setEditingItem(item);
    setItemPriceSum(
      item.price_tiyin !== null && item.price_tiyin !== undefined
        ? String(Math.trunc(item.price_tiyin / TIYIN_PER_UZS))
        : "",
    );
    setItemPriceOnRequest(item.price_on_request);
    setItemPreorder(item.requires_preorder);
    const vMap: Record<number, string> = {};
    for (const v of item.variants) {
      vMap[v.id] = String(Math.trunc(v.price_tiyin / TIYIN_PER_UZS));
    }
    setVariantPricesSum(vMap);
  };

  const handleSaveMenuItem = async () => {
    if (!editingItem || !accessToken) return;
    setSaving(true);
    try {
      await updateAdminMenuItem(
        editingItem.id,
        {
          price_tiyin:
            !itemPriceOnRequest && itemPriceSum
              ? Math.round(Number(itemPriceSum) * TIYIN_PER_UZS)
              : undefined,
          price_on_request: itemPriceOnRequest,
          requires_preorder: itemPreorder,
          needs_review: false,
        },
        accessToken,
      );
      for (const v of editingItem.variants) {
        const nextSum = Number(variantPricesSum[v.id]);
        if (Number.isFinite(nextSum) && nextSum >= 0) {
          const nextTiyin = Math.round(nextSum * TIYIN_PER_UZS);
          if (nextTiyin !== v.price_tiyin) {
            await updateAdminMenuVariant(v.id, { price_tiyin: nextTiyin }, accessToken);
          }
        }
      }
      pushToast({ title: t("savedSuccess"), variant: "success" });
      setEditingItem(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-menu"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredSpaces = useMemo(() => {
    const q = spaceSearch.trim().toLowerCase();
    return (spacesQuery.data ?? []).filter((s) => {
      if (spaceFilter === "pending" && !s.details_pending) return false;
      if (spaceFilter === "active" && !s.is_active) return false;
      if (!q) return true;
      return s.name_uz.toLowerCase().includes(q) || s.code.toLowerCase().includes(q);
    });
  }, [spaceFilter, spaceSearch, spacesQuery.data]);

  const flatMenuItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    const list: (AdminMenuItem & {
      categoryName: string;
      variants: { id: number; label: string; price_tiyin: number }[];
    })[] = [];
    for (const cat of menuQuery.data ?? []) {
      for (const item of cat.items) {
        if (menuFilter === "stoplist" && item.in_stock) continue;
        if (menuFilter === "review" && !item.needs_review) continue;
        if (q && !item.name_uz.toLowerCase().includes(q) && !item.code.toLowerCase().includes(q)) {
          continue;
        }
        list.push({ ...item, categoryName: cat.name_uz });
      }
    }
    return list;
  }, [menuFilter, menuQuery.data, menuSearch]);

  if (spacesQuery.isLoading || menuQuery.isLoading) return <LoadingPanel />;
  if (spacesQuery.isError || menuQuery.isError) {
    return <ErrorStatePanel onRetry={() => void spacesQuery.refetch()} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Chip selected={tab === "spaces"} onClick={() => setTab("spaces")}>
          {t("cmsSpacesTab")} ({spacesQuery.data?.length ?? 0})
        </Chip>
        <Chip selected={tab === "menu"} onClick={() => setTab("menu")}>
          {t("cmsMenuTab")}
        </Chip>
        <Chip selected={tab === "map"} onClick={() => setTab("map")}>
          Xarita muharriri
        </Chip>
      </div>

      {tab === "map" ? (
        <AdminFloorMapEditor
          spaces={spacesQuery.data ?? []}
          accessToken={accessToken ?? ""}
        />
      ) : tab === "spaces" ? (
        <Card>
          <CardContent className="space-y-4 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Chip
                  selected={spaceFilter === "all"}
                  onClick={() => setSpaceFilter("all")}
                >
                  {t("filterAll")}
                </Chip>
                <Chip
                  selected={spaceFilter === "pending"}
                  onClick={() => setSpaceFilter("pending")}
                >
                  {t("detailsPendingBadge")}
                </Chip>
                <Chip
                  selected={spaceFilter === "active"}
                  onClick={() => setSpaceFilter("active")}
                >
                  {t("activeOnlyFilter")}
                </Chip>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-52">
                  <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
                  <input
                    type="search"
                    value={spaceSearch}
                    onChange={(e) => setSpaceSearch(e.target.value)}
                    placeholder={t("searchPlaceholder")}
                    className="min-h-[40px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
                  />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsvFile(
                      `spaces-${todayTashkentIso()}.csv`,
                      ["ID", "Code", "Name", "CapMin", "CapMax", "PriceUZS", "Active", "DetailsPending"],
                      filteredSpaces.map((s) => [
                        s.id,
                        s.code,
                        s.name_uz,
                        s.capacity_min ?? "",
                        s.capacity_max ?? "",
                        s.price_tiyin ? formatUzsFromTiyin(s.price_tiyin) : "",
                        s.is_active ? "yes" : "no",
                        s.details_pending ? "yes" : "no",
                      ]),
                    )
                  }
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {t("exportCsv")}
                </Button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {filteredSpaces.map((sp) => (
                <div
                  key={sp.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-background/60 p-3.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{sp.name_uz}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {sp.details_pending ? (
                          <Badge variant="accent">
                            <AlertCircle className="mr-1 h-3 w-3" />
                            {t("detailsPendingBadge")}
                          </Badge>
                        ) : null}
                        <Badge variant={sp.is_active ? "secondary" : "outline"}>
                          {sp.is_active ? t("activeBadge") : t("inactiveBadge")}
                        </Badge>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {sp.code} · {sp.capacity_min ?? "?"}–{sp.capacity_max ?? "?"}{" "}
                      {t("guestsShort")} ·{" "}
                      {sp.price_tiyin ? formatUzsFromTiyin(sp.price_tiyin) : t("priceNullLabel")}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => openSpaceEditor(sp)}>
                    <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                    {t("editAndMediaBtn")}
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="space-y-4 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Chip
                  selected={menuFilter === "all"}
                  onClick={() => setMenuFilter("all")}
                >
                  {t("filterAll")}
                </Chip>
                <Chip
                  selected={menuFilter === "stoplist"}
                  onClick={() => setMenuFilter("stoplist")}
                >
                  Stop-list
                </Chip>
                <Chip
                  selected={menuFilter === "review"}
                  onClick={() => setMenuFilter("review")}
                >
                  {t("needsReviewFilter")}
                </Chip>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-52">
                  <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
                  <input
                    type="search"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder={t("searchPlaceholder")}
                    className="min-h-[40px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
                  />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsvFile(
                      `menu-${todayTashkentIso()}.csv`,
                      ["ID", "Category", "Name", "Unit", "PriceUZS", "InStock", "NeedsReview"],
                      flatMenuItems.map((i) => [
                        i.id,
                        i.categoryName,
                        i.name_uz,
                        i.unit,
                        i.price_tiyin ? formatUzsFromTiyin(i.price_tiyin) : "on_request",
                        i.in_stock ? "yes" : "no",
                        i.needs_review ? "yes" : "no",
                      ]),
                    )
                  }
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {t("exportCsv")}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              {flatMenuItems.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-background/60 p-3 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{item.name_uz}</span>
                      <Badge variant="secondary">{item.categoryName}</Badge>
                      {!item.in_stock ? (
                        <Badge variant="outline">Stop-list</Badge>
                      ) : null}
                      {item.needs_review ? (
                        <Badge variant="accent">{t("needsReviewBadge")}</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {item.price_on_request
                        ? t("priceOnRequestLabel")
                        : item.price_tiyin
                          ? formatUzsFromTiyin(item.price_tiyin)
                          : `${item.variants.length} variant`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={item.in_stock ? "outline" : "default"}
                      onClick={() => void handleToggleStock(item)}
                    >
                      <Power className="mr-1 h-3.5 w-3.5" />
                      {item.in_stock ? t("putStopListBtn") : t("restoreStockBtn")}
                    </Button>
                    {item.needs_review ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleApproveReview(item)}
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                        {t("approveReviewBtn")}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openMenuEditor(item)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Space editor BottomSheet */}
      <BottomSheet
        open={Boolean(editingSpace)}
        onClose={() => setEditingSpace(null)}
        title={editingSpace?.name_uz ?? ""}
      >
        {editingSpace ? (
          <div className="space-y-3 text-sm">
            <input
              type="text"
              value={spNameUz}
              onChange={(e) => setSpNameUz(e.target.value)}
              placeholder="Nomi (UZ)"
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={spCapMin}
                onChange={(e) => setSpCapMin(e.target.value)}
                placeholder="Min sig'im"
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
              <input
                type="number"
                value={spCapMax}
                onChange={(e) => setSpCapMax(e.target.value)}
                placeholder="Max sig'im"
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={spPriceSum}
                onChange={(e) => setSpPriceSum(e.target.value)}
                placeholder="Narx (so'm)"
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
              <input
                type="number"
                value={spTvInch}
                onChange={(e) => setSpTvInch(e.target.value)}
                placeholder="TV (dyuym)"
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Qavat (floor)</label>
                <select
                  aria-label="Qavat (floor)"
                  value={spFloor}
                  onChange={(e) => setSpFloor(e.target.value as "" | "1" | "2")}
                  className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
                >
                  <option value="">Bo&apos;sh (noma&apos;lum)</option>
                  <option value="1">1-qavat</option>
                  <option value="2">2-qavat</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Bron rejimi (booking_mode)</label>
                <select
                  aria-label="Bron rejimi (booking_mode)"
                  value={spBookingMode}
                  onChange={(e) =>
                    setSpBookingMode(e.target.value as AdminSpace["booking_mode"])
                  }
                  className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
                >
                  <option value="exclusive">exclusive</option>
                  <option value="event_request">event_request</option>
                  <option value="info_only">info_only</option>
                  <option value="pool" disabled={spaceUnits.length === 0}>
                    pool {spaceUnits.length === 0 ? "(stol qo'shing)" : ""}
                  </option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              {SEATING_STYLES.map((style) => (
                <label key={style} className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={spSeating.includes(style)}
                    onChange={(e) =>
                      setSpSeating((prev) =>
                        e.target.checked
                          ? [...prev, style]
                          : prev.filter((x) => x !== style),
                      )
                    }
                  />
                  {style}
                </label>
              ))}
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={spAc}
                  onChange={(e) => setSpAc(e.target.checked)}
                />
                Konditsioner
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={spCallBtn}
                  onChange={(e) => setSpCallBtn(e.target.checked)}
                />
                Chaqirish tugmasi
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={spActive}
                  onChange={(e) => setSpActive(e.target.checked)}
                />
                {t("activeBadge")}
              </label>
            </div>

            <textarea
              value={spNotesUz}
              onChange={(e) => setSpNotesUz(e.target.value)}
              rows={2}
              placeholder="Izoh..."
              className="w-full rounded-md border border-border bg-background p-2.5 text-sm"
            />

            {/* space_units management */}
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Stollar (space_units)</span>
                <span className="text-[11px] text-muted-foreground">
                  {spaceUnits.length} ta
                </span>
              </div>
              {spaceUnits.length > 0 ? (
                <div className="space-y-1.5">
                  {spaceUnits.map((unit) => (
                    <div
                      key={unit.id}
                      className="flex items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{unit.label}</span>
                        <span className="text-muted-foreground">{unit.seats} o&apos;rin</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={unitSaving}
                          onClick={() => void handleToggleUnitActive(unit.id, unit.is_active)}
                          className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                            unit.is_active
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {unit.is_active ? "Faol" : "Nofaol"}
                        </button>
                        <button
                          type="button"
                          disabled={unitSaving}
                          onClick={() => void handleDeleteUnit(unit.id)}
                          aria-label={`Delete unit ${unit.label}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Stollar hali qo&apos;shilmagan. Pool rejimi uchun stol qo&apos;shing.
                </p>
              )}
              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-[1fr_90px_auto_auto]">
                <input
                  type="text"
                  value={newUnitLabel}
                  onChange={(e) => setNewUnitLabel(e.target.value)}
                  placeholder="Stol nomi (masalan: Stol 1)"
                  className="min-h-[38px] rounded-md border border-border bg-background px-2.5 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={newUnitSeats}
                  onChange={(e) => setNewUnitSeats(e.target.value)}
                  placeholder="O'rin"
                  className="min-h-[38px] rounded-md border border-border bg-background px-2.5 text-xs"
                />
                <label className="inline-flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={newUnitActive}
                    onChange={(e) => setNewUnitActive(e.target.checked)}
                  />
                  Faol
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={unitSaving || !newUnitLabel.trim()}
                  onClick={() => void handleCreateUnit()}
                >
                  Stol qo&apos;shish
                </Button>
              </div>
            </div>

            {/* Presigned Media Upload (with Canvas compression) */}
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">{t("mediaSectionTitle")}</span>
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded border border-border px-2.5 text-xs font-medium hover:bg-muted">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingMedia ? t("uploadingLabel") : t("uploadMediaBtn")}
                  <input
                    type="file"
                    accept="image/*,video/mp4,video/webm"
                    className="hidden"
                    disabled={uploadingMedia}
                    onChange={(e) => void handleSpaceFileUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
              {(editingSpace.media ?? []).length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {(editingSpace.media ?? []).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center gap-1.5 rounded border border-border px-2 py-1 text-xs"
                    >
                      <span className="max-w-[140px] truncate">{m.url}</span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMedia(editingSpace.id, m.id)}
                        aria-label="Delete media"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => void handleSaveSpace(false)}
              >
                {t("saveBtn")}
              </Button>
              <Button
                disabled={saving}
                onClick={() => void handleSaveSpace(true)}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                {t("completeAndActivateSpaceBtn")}
              </Button>
            </div>
          </div>
        ) : null}
      </BottomSheet>

      {/* Menu Item editor BottomSheet */}
      <BottomSheet
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title={editingItem?.name_uz ?? ""}
      >
        {editingItem ? (
          <div className="space-y-3 text-sm">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={itemPriceOnRequest}
                onChange={(e) => setItemPriceOnRequest(e.target.checked)}
              />
              {t("priceOnRequestLabel")}
            </label>
            {!itemPriceOnRequest && editingItem.variants.length === 0 ? (
              <input
                type="number"
                value={itemPriceSum}
                onChange={(e) => setItemPriceSum(e.target.value)}
                placeholder="Narx (so'm)"
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            ) : null}
            {editingItem.variants.length > 0 ? (
              <div className="space-y-2">
                {editingItem.variants.map((v) => (
                  <div key={v.id} className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium">{v.label}</span>
                    <input
                      type="number"
                      value={variantPricesSum[v.id] ?? ""}
                      onChange={(e) =>
                        setVariantPricesSum((prev) => ({
                          ...prev,
                          [v.id]: e.target.value,
                        }))
                      }
                      className="min-h-[40px] w-36 rounded-md border border-border bg-background px-3 text-right"
                    />
                  </div>
                ))}
              </div>
            ) : null}
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={itemPreorder}
                onChange={(e) => setItemPreorder(e.target.checked)}
              />
              requires_preorder
            </label>
            <Button
              className="w-full"
              disabled={saving}
              onClick={() => void handleSaveMenuItem()}
            >
              {t("saveBtn")}
            </Button>
          </div>
        ) : null}
      </BottomSheet>
    </div>
  );
}
