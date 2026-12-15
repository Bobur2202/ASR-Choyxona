"use client";

import {
  formatUzsFromTiyin,
  PAYMENT_METHODS,
  type AdminMenuItem,
  type OrderStatus,
  type StaffOrder,
} from "@asr/shared";
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Chip,
  QuantityStepper,
  StatusBadge,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  Check,
  ChefHat,
  Clock,
  Lock,
  Plus,
  Power,
  Utensils,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "@/components/shared/state-panels";
import {
  formatTashkentTime,
  playAlertChime,
  sortKitchenPreorders,
} from "@/lib/admin-utils";
import {
  closeStaffSession,
  fetchAdminMenu,
  fetchKitchenPreorders,
  fetchPublicSpaces,
  fetchStaffOrders,
  fetchStaffSessions,
  fetchStaffWaiterCalls,
  staffCreateOrder,
  toggleMenuItemStock,
  updateStaffOrderPayment,
  updateStaffOrderStatus,
  updateStaffWaiterCall,
} from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";

function formatElapsed(createdAtIso: string, nowMs: number): { label: string; urgent: boolean } {
  const diffSec = Math.max(
    0,
    Math.floor((nowMs - new Date(createdAtIso).getTime()) / 1000),
  );
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
    urgent: mins >= 20,
  };
}

export default function StaffDashboardPage() {
  const t = useTranslations("ops");
  const tPublic = useTranslations("public");
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { user, accessToken } = useAuth();

  const [mode, setMode] = useState<"kds" | "waiter">(
    user?.role === "kitchen" ? "kds" : "waiter",
  );
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [stopListOpen, setStopListOpen] = useState(false);

  // Waiter manual dish addition sheet
  const [manualSpaceId, setManualSpaceId] = useState<number | null>(null);
  const [manualSessionId, setManualSessionId] = useState<number | null>(null);
  const [manualQuantities, setManualQuantities] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user?.role === "kitchen") setMode("kds");
  }, [user?.role]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const ordersQuery = useQuery({
    queryKey: ["staff-orders"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchStaffOrders({}, accessToken!),
  });

  const preordersQuery = useQuery({
    queryKey: ["kitchen-preorders"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchKitchenPreorders(accessToken!),
  });

  const sessionsQuery = useQuery({
    queryKey: ["staff-sessions"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchStaffSessions(accessToken!),
  });

  const callsQuery = useQuery({
    queryKey: ["staff-calls"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchStaffWaiterCalls(undefined, accessToken!),
  });

  const menuQuery = useQuery({
    queryKey: ["admin-menu"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAdminMenu(accessToken!),
  });

  const spacesQuery = useQuery({
    queryKey: ["public-spaces"],
    queryFn: fetchPublicSpaces,
  });

  const kdsOrders = useMemo(
    () =>
      (ordersQuery.data ?? []).filter((o) =>
        ["new", "accepted", "cooking", "ready"].includes(o.status),
      ),
    [ordersQuery.data],
  );

  const sortedPreorders = useMemo(
    () => sortKitchenPreorders(preordersQuery.data ?? []),
    [preordersQuery.data],
  );

  const openCalls = useMemo(
    () => (callsQuery.data ?? []).filter((c) => c.status !== "resolved"),
    [callsQuery.data],
  );

  const allMenuItems = useMemo(() => {
    const list: (AdminMenuItem & {
      variants: { id: number; label: string; price_tiyin: number }[];
    })[] = [];
    for (const c of menuQuery.data ?? []) {
      list.push(...c.items);
    }
    return list;
  }, [menuQuery.data]);

  const handleOrderStatus = async (order: StaffOrder, status: OrderStatus) => {
    if (!accessToken) return;
    try {
      await updateStaffOrderStatus(order.id, status, accessToken);
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["staff-orders"] });
      await queryClient.invalidateQueries({ queryKey: ["kitchen-preorders"] });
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
        variant: "info",
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-menu"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const handleCallStatus = async (callId: number, status: "acknowledged" | "resolved") => {
    if (!accessToken) return;
    try {
      await updateStaffWaiterCall(callId, status, accessToken);
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["staff-calls"] });
      await queryClient.invalidateQueries({ queryKey: ["staff-sessions"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const handleManualOrderSubmit = async () => {
    if (!accessToken || !manualSpaceId) return;
    const itemsPayload: { item_id: number; variant_id?: number | null; quantity: number }[] = [];
    for (const [key, qty] of Object.entries(manualQuantities)) {
      if (qty <= 0) continue;
      const [itemIdStr, varIdStr] = key.split(":");
      itemsPayload.push({
        item_id: Number(itemIdStr),
        variant_id: varIdStr === "base" ? null : Number(varIdStr),
        quantity: qty,
      });
    }
    if (itemsPayload.length === 0) return;
    setSubmitting(true);
    try {
      await staffCreateOrder(
        {
          space_id: manualSpaceId,
          session_id: manualSessionId,
          items: itemsPayload,
        },
        accessToken,
      );
      pushToast({ title: t("manualOrderCreatedToast"), variant: "success" });
      setManualSpaceId(null);
      setManualSessionId(null);
      setManualQuantities({});
      await queryClient.invalidateQueries({ queryKey: ["staff-orders"] });
      await queryClient.invalidateQueries({ queryKey: ["staff-sessions"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOrderPayment = async (
    orderId: number,
    method: (typeof PAYMENT_METHODS)[number],
  ) => {
    if (!accessToken) return;
    try {
      await updateStaffOrderPayment(
        orderId,
        { payment_method: method, paid: true },
        accessToken,
      );
      pushToast({ title: t("paymentMarkedToast"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["staff-orders"] });
      await queryClient.invalidateQueries({ queryKey: ["staff-sessions"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const handleCloseSession = async (sessionId: number) => {
    if (!accessToken) return;
    try {
      await closeStaffSession(sessionId, accessToken);
      pushToast({ title: t("sessionClosedToast"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["staff-sessions"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  if (ordersQuery.isLoading || sessionsQuery.isLoading) return <LoadingPanel />;
  if (ordersQuery.isError) {
    return <ErrorStatePanel onRetry={() => void ordersQuery.refetch()} />;
  }

  return (
    <div className="space-y-5">
      {/* Mode switcher & KDS sound + Stop-list */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Chip selected={mode === "waiter"} onClick={() => setMode("waiter")}>
            <Utensils className="mr-1.5 h-4 w-4" />
            {t("waiterModeTab")} ({openCalls.length})
          </Chip>
          <Chip selected={mode === "kds"} onClick={() => setMode("kds")}>
            <ChefHat className="mr-1.5 h-4 w-4" />
            {t("kdsModeTab")} ({kdsOrders.length})
          </Chip>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playAlertChime();
            }}
          >
            {soundEnabled ? (
              <Volume2 className="mr-1.5 h-4 w-4" />
            ) : (
              <VolumeX className="mr-1.5 h-4 w-4" />
            )}
            {t("kdsSoundBtn")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setStopListOpen(true)}
          >
            <Power className="mr-1.5 h-4 w-4" />
            Stop-list ({allMenuItems.filter((i) => !i.in_stock).length})
          </Button>
        </div>
      </div>

      {mode === "kds" ? (
        <div className="space-y-6">
          {/* Sorted Pre-orders */}
          {sortedPreorders.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{t("kdsPreordersTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {sortedPreorders.map((po) => (
                  <div
                    key={po.order_id}
                    className="space-y-2 rounded-lg border-2 border-accent/50 bg-accent/10 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-bold">
                        #{po.order_id} · {po.arrival_at_tashkent}
                      </span>
                      <StatusBadge status={po.status} />
                    </div>
                    {po.kitchen_start_at_tashkent ? (
                      <p className="text-sm font-semibold text-primary">
                        {t("kitchenStartLabel")}: {po.kitchen_start_at_tashkent}
                      </p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      {po.guests_count} {t("guestsShort")}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {/* Active Kitchen Tickets (Large KDS typography + live timer) */}
          {kdsOrders.length === 0 ? (
            <EmptyStatePanel title={t("kdsEmptyTitle")} />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {kdsOrders.map((order) => {
                const timer = formatElapsed(order.created_at, nowMs);
                return (
                  <Card
                    key={order.id}
                    className={
                      timer.urgent
                        ? "border-2 border-destructive"
                        : "border border-border"
                    }
                  >
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xl font-bold">
                          #{order.id} · {order.space_name_uz ?? order.type}
                        </span>
                        <Badge variant={timer.urgent ? "accent" : "outline"} className="text-sm">
                          <Clock className="mr-1 h-4 w-4" />
                          {timer.label}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <StatusBadge status={order.status} />
                        <Badge variant="secondary">{order.type}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <ul className="space-y-1.5 text-base font-semibold">
                        {order.items.map((it) => (
                          <li key={it.id} className="flex justify-between gap-2">
                            <span>
                              {it.item_name_uz}
                              {it.variant_label ? ` (${it.variant_label})` : ""}
                            </span>
                            <span className="tabular-nums text-primary">
                              × {String(it.quantity)}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {order.notes ? (
                        <p className="rounded bg-muted p-2 text-sm text-muted-foreground">
                          {order.notes}
                        </p>
                      ) : null}
                      <div className="grid grid-cols-2 gap-2">
                        {order.status === "new" ? (
                          <Button
                            className="col-span-2 min-h-[48px] text-base"
                            onClick={() => void handleOrderStatus(order, "accepted")}
                          >
                            {t("kanban.accepted")}
                          </Button>
                        ) : null}
                        {order.status === "accepted" ? (
                          <Button
                            className="col-span-2 min-h-[48px] text-base"
                            onClick={() => void handleOrderStatus(order, "cooking")}
                          >
                            {t("kanban.cooking")}
                          </Button>
                        ) : null}
                        {order.status === "cooking" ? (
                          <Button
                            className="col-span-2 min-h-[48px] text-base"
                            onClick={() => void handleOrderStatus(order, "ready")}
                          >
                            {t("kanban.ready")}
                          </Button>
                        ) : null}
                        {order.status === "ready" ? (
                          <Button
                            variant="secondary"
                            className="col-span-2 min-h-[48px] text-base"
                            onClick={() => void handleOrderStatus(order, "served")}
                          >
                            {t("kanban.served")}
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Open Waiter & Bill Calls */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BellRing className="h-4 w-4 text-destructive" />
                {t("waiterCallsTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {openCalls.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("noOpenCalls")}</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {openCalls.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">{c.space_name_uz}</span>
                          <Badge variant="outline">{c.type}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {formatTashkentTime(c.created_at)} · {c.status}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {c.status === "pending" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1"
                            onClick={() => void handleCallStatus(c.id, "acknowledged")}
                          >
                            {t("ackCallBtn")}
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => void handleCallStatus(c.id, "resolved")}
                        >
                          <Check className="mr-1 h-4 w-4" />
                          {t("resolveCallBtn")}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Active Table Sessions + Manual Order + Payment + Close Bill */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">{t("activeSessionsTitle")}</h2>
            <select
              aria-label={t("openManualOrderBtn")}
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                setManualSpaceId(Number(e.target.value));
                setManualSessionId(null);
              }}
              className="min-h-[44px] rounded-md border border-border bg-card px-3 text-sm font-medium"
            >
              <option value="">+ {t("openManualOrderBtn")}</option>
              {(spacesQuery.data ?? []).map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name_uz}
                </option>
              ))}
            </select>
          </div>

          {(sessionsQuery.data ?? []).length === 0 ? (
            <EmptyStatePanel title={t("noActiveSessions")} />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {(sessionsQuery.data ?? []).map((sess) => {
                const sessionOrders = (ordersQuery.data ?? []).filter(
                  (o) => o.session_id === sess.id && o.status !== "cancelled",
                );
                return (
                  <Card key={sess.id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-base">
                          {sess.space_name_uz}
                        </CardTitle>
                        <Badge variant="accent">
                          {formatUzsFromTiyin(sess.total_tiyin)}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {sess.orders_count} ta zakaz ·{" "}
                        {formatUzsFromTiyin(sess.unpaid_tiyin)} to&apos;lanmagan
                      </p>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      {sessionOrders.map((ord) => (
                        <div
                          key={ord.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-2.5 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold">#{ord.id}</span> ·{" "}
                            {formatUzsFromTiyin(ord.total_tiyin)}
                          </div>
                          {ord.paid ? (
                            <Badge variant="secondary">
                              {tPublic(`paymentMethods.${ord.payment_method ?? "cash"}`)}
                            </Badge>
                          ) : (
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                if (!e.target.value) return;
                                void handleOrderPayment(
                                  ord.id,
                                  e.target.value as (typeof PAYMENT_METHODS)[number],
                                );
                              }}
                              className="min-h-[36px] rounded border border-border bg-background px-2"
                            >
                              <option value="">{t("markPaidLabel")}</option>
                              {PAYMENT_METHODS.map((pm) => (
                                <option key={pm} value={pm}>
                                  {tPublic(`paymentMethods.${pm}`)}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ))}

                      <div className="flex gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => {
                            setManualSpaceId(sess.space_id);
                            setManualSessionId(sess.id);
                          }}
                        >
                          <Plus className="mr-1 h-4 w-4" />
                          {t("addDishBtn")}
                        </Button>
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => void handleCloseSession(sess.id)}
                        >
                          <Lock className="mr-1 h-4 w-4" />
                          {t("closeSessionBtn")}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Manual Dish Addition BottomSheet */}
      <BottomSheet
        open={Boolean(manualSpaceId)}
        onClose={() => {
          setManualSpaceId(null);
          setManualSessionId(null);
        }}
        title={t("addDishBtn")}
      >
        <div className="space-y-3">
          {allMenuItems
            .filter((i) => i.in_stock && !i.price_on_request)
            .map((item) => {
              if (item.variants.length > 0) {
                return item.variants.map((v) => {
                  const key = `${item.id}:${v.id}`;
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 border-b border-border/50 pb-2 text-sm"
                    >
                      <div>
                        <p className="font-medium">
                          {item.name_uz} ({v.label})
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatUzsFromTiyin(v.price_tiyin)}
                        </p>
                      </div>
                      <QuantityStepper
                        value={manualQuantities[key] ?? 0}
                        step={item.unit === "kg" ? 0.5 : 1}
                        onChange={(q) =>
                          setManualQuantities((prev) => ({ ...prev, [key]: q }))
                        }
                      />
                    </div>
                  );
                });
              }
              const key = `${item.id}:base`;
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 border-b border-border/50 pb-2 text-sm"
                >
                  <div>
                    <p className="font-medium">{item.name_uz}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatUzsFromTiyin(item.price_tiyin)}
                    </p>
                  </div>
                  <QuantityStepper
                    value={manualQuantities[key] ?? 0}
                    step={item.unit === "kg" ? 0.5 : 1}
                    onChange={(q) =>
                      setManualQuantities((prev) => ({ ...prev, [key]: q }))
                    }
                  />
                </div>
              );
            })}
          <Button
            className="w-full"
            disabled={submitting}
            onClick={() => void handleManualOrderSubmit()}
          >
            {t("sendToKitchenBtn")}
          </Button>
        </div>
      </BottomSheet>

      {/* Quick Stop-List Drawer */}
      <BottomSheet
        open={stopListOpen}
        onClose={() => setStopListOpen(false)}
        title="Stop-list"
      >
        <div className="space-y-2 text-sm">
          {allMenuItems.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between rounded border border-border px-3 py-2"
            >
              <span className={!item.in_stock ? "line-through text-muted-foreground" : ""}>
                {item.name_uz}
              </span>
              <Button
                size="sm"
                variant={item.in_stock ? "outline" : "default"}
                onClick={() => void handleToggleStock(item)}
              >
                {item.in_stock ? t("putStopListBtn") : t("restoreStockBtn")}
              </Button>
            </div>
          ))}
        </div>
      </BottomSheet>
    </div>
  );
}
