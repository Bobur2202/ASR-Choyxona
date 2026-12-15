"use client";

import {
  formatUzsFromTiyin,
  PAYMENT_METHODS,
  type OrderStatus,
  type OrderType,
  type StaffOrder,
} from "@asr/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Chip,
  StatusBadge,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Banknote, Download, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { ErrorStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import { formatTashkentTime, todayTashkentIso } from "@/lib/admin-utils";
import {
  fetchStaffOrders,
  updateStaffOrderPayment,
  updateStaffOrderStatus,
} from "@/lib/api-client";
import { downloadCsvFile } from "@/lib/csv-export";
import { useAuth } from "@/providers/auth-provider";

const KANBAN_COLUMNS: readonly { status: OrderStatus; next?: OrderStatus }[] = [
  { status: "new", next: "accepted" },
  { status: "accepted", next: "cooking" },
  { status: "cooking", next: "ready" },
  { status: "ready", next: "served" },
  { status: "served", next: "completed" },
  { status: "completed" },
];

export default function AdminOrdersKanbanPage() {
  const t = useTranslations("ops");
  const tPublic = useTranslations("public");
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { accessToken } = useAuth();

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<OrderType | "all">("all");
  const [busyId, setBusyId] = useState<number | null>(null);

  const ordersQuery = useQuery({
    queryKey: ["admin-orders"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchStaffOrders({}, accessToken!),
  });

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ordersQuery.data ?? []).filter((o) => {
      if (typeFilter !== "all" && o.type !== typeFilter) return false;
      if (!q) return true;
      const itemsText = o.items.map((i) => i.item_name_uz).join(" ").toLowerCase();
      return (
        String(o.id).includes(q) ||
        (o.space_name_uz ?? "").toLowerCase().includes(q) ||
        (o.booking_guest_name ?? "").toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [ordersQuery.data, search, typeFilter]);

  const handleAdvanceStatus = async (order: StaffOrder, nextStatus: OrderStatus) => {
    if (!accessToken) return;
    setBusyId(order.id);
    try {
      await updateStaffOrderStatus(order.id, nextStatus, accessToken);
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handlePayment = async (
    order: StaffOrder,
    method: (typeof PAYMENT_METHODS)[number],
  ) => {
    if (!accessToken) return;
    setBusyId(order.id);
    try {
      await updateStaffOrderPayment(
        order.id,
        { payment_method: method, paid: true },
        accessToken,
      );
      pushToast({ title: t("paymentMarkedToast"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  if (ordersQuery.isLoading) return <LoadingPanel />;
  if (ordersQuery.isError) {
    return <ErrorStatePanel onRetry={() => void ordersQuery.refetch()} />;
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "preorder", "dine_in", "takeaway"] as const).map((tp) => (
              <Chip
                key={tp}
                selected={typeFilter === tp}
                onClick={() => setTypeFilter(tp)}
              >
                {tp}
              </Chip>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="min-h-[40px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsvFile(
                  `orders-${todayTashkentIso()}.csv`,
                  ["ID", "Type", "Space", "Status", "TotalUZS", "Paid", "Method", "Created"],
                  filteredOrders.map((o) => [
                    o.id,
                    o.type,
                    o.space_name_uz ?? "",
                    o.status,
                    formatUzsFromTiyin(o.total_tiyin) ?? "0",
                    o.paid ? "yes" : "no",
                    o.payment_method ?? "",
                    formatTashkentTime(o.created_at),
                  ]),
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t("exportCsv")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Kanban Board (horizontal on desktop/tablet, stacked on phone) */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {KANBAN_COLUMNS.map((col) => {
          const cards = filteredOrders.filter((o) => o.status === col.status);
          return (
            <Card key={col.status} className="flex flex-col">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm">{t(`kanban.${col.status}`)}</CardTitle>
                  <Badge variant="outline">{cards.length}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {cards.map((o) => (
                  <div
                    key={o.id}
                    className="space-y-2 rounded-lg border border-border bg-background/60 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        #{o.id} · {o.space_name_uz ?? o.type}
                      </span>
                      <StatusBadge status={o.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <Badge variant="secondary">{o.type}</Badge>
                      <span>{formatTashkentTime(o.created_at)}</span>
                      {o.booking_start_at ? (
                        <span>
                          · {t("arrivalLabel")}: {formatTashkentTime(o.booking_start_at)}
                        </span>
                      ) : null}
                    </div>
                    <ul className="space-y-0.5 text-xs">
                      {o.items.map((it) => (
                        <li key={it.id}>
                          • {it.item_name_uz}
                          {it.variant_label ? ` (${it.variant_label})` : ""} ×{" "}
                          {String(it.quantity)}
                        </li>
                      ))}
                    </ul>
                    <div className="flex items-center justify-between border-t border-border/60 pt-2">
                      <span className="font-semibold">
                        {formatUzsFromTiyin(o.total_tiyin)}
                      </span>
                      {o.paid ? (
                        <Badge variant="accent">
                          <Banknote className="mr-1 h-3 w-3" />
                          {tPublic(`paymentMethods.${o.payment_method ?? "cash"}`)}
                        </Badge>
                      ) : (
                        <select
                          aria-label={t("markPaidLabel")}
                          defaultValue=""
                          disabled={busyId === o.id}
                          onChange={(e) => {
                            if (!e.target.value) return;
                            void handlePayment(
                              o,
                              e.target.value as (typeof PAYMENT_METHODS)[number],
                            );
                          }}
                          className="min-h-[36px] rounded border border-border bg-background px-2 text-xs"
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
                    {col.next || o.status === "new" || o.status === "accepted" ? (
                      <div className="flex items-center gap-2 pt-1">
                        {col.next ? (
                          <Button
                            size="sm"
                            className="flex-1"
                            disabled={busyId === o.id}
                            onClick={() => void handleAdvanceStatus(o, col.next!)}
                          >
                            {t(`kanban.${col.next}`)}
                            <ArrowRight className="ml-1 h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                        {o.status === "new" || o.status === "accepted" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyId === o.id}
                            onClick={() => void handleAdvanceStatus(o, "cancelled")}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
