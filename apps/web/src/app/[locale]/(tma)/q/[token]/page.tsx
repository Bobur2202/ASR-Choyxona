"use client";

import { pickLocalizedText, type TableSessionRead } from "@asr/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  MenuItemCard,
  PriceTag,
  StatusBadge,
  VariantSheet,
  useToast,
  type DishVariantOption,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, QrCode, Receipt } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import {
  createQrSessionOrder,
  createQrWaiterCall,
  fetchPublicMenu,
  fetchPublicSpaces,
  fetchQrSessionBill,
  scanQrToken,
} from "@/lib/api-client";
import { useTelegram } from "@/providers/telegram-provider";

export default function QrTablePage() {
  const params = useParams<{ token: string }>();
  const locale = useLocale();
  const t = useTranslations("tmaFlow");
  const queryClient = useQueryClient();
  const { hapticNotify } = useTelegram();
  const { pushToast } = useToast();

  const [session, setSession] = useState<TableSessionRead | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(true);
  const [callingBusy, setCallingBusy] = useState(false);
  const [variantItemId, setVariantItemId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    async function initScan() {
      setScanning(true);
      setScanError(null);
      try {
        const res = await scanQrToken(decodeURIComponent(params.token));
        if (active) setSession(res);
      } catch (err) {
        if (active) {
          setScanError(err instanceof Error ? err.message : t("qrInvalidError"));
        }
      } finally {
        if (active) setScanning(false);
      }
    }
    void initScan();
    return () => {
      active = false;
    };
  }, [params.token, t]);

  const spacesQuery = useQuery({
    queryKey: ["public-spaces"],
    queryFn: fetchPublicSpaces,
    enabled: Boolean(session),
  });

  const menuQuery = useQuery({
    queryKey: ["public-menu"],
    queryFn: fetchPublicMenu,
    enabled: Boolean(session),
  });

  const billQuery = useQuery({
    queryKey: ["qr-bill", session?.id],
    queryFn: () => fetchQrSessionBill(session!.id, session!.session_token),
    enabled: Boolean(session),
    refetchInterval: 10_000,
  });

  if (scanning) {
    return (
      <div className="p-4">
        <LoadingPanel />
      </div>
    );
  }

  if (scanError || !session) {
    return (
      <div className="p-4">
        <ErrorStatePanel
          message={scanError ?? t("qrInvalidError")}
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  const spaceObj = spacesQuery.data?.find((s) => s.id === session.space_id);
  const spaceName = spaceObj
    ? (pickLocalizedText(locale, {
        uz: spaceObj.name_uz,
        ru: spaceObj.name_ru,
        en: spaceObj.name_en,
      }) ?? spaceObj.name_uz)
    : session.space_code;

  const handleCall = async (type: "waiter" | "bill") => {
    setCallingBusy(true);
    try {
      await createQrWaiterCall(session.id, session.session_token, { type });
      hapticNotify("success");
      pushToast({
        title: type === "waiter" ? t("waiterCalledSuccess") : t("billCalledSuccess"),
        variant: "success",
      });
    } catch (err) {
      hapticNotify("error");
      pushToast({
        title: err instanceof Error ? err.message : t("submitError"),
        variant: "error",
      });
    } finally {
      setCallingBusy(false);
    }
  };

  const handleQuickAddOrder = async (
    itemId: number,
    variantId: number | null,
    qty = 1,
  ) => {
    try {
      await createQrSessionOrder(session.id, session.session_token, {
        items: [{ item_id: itemId, variant_id: variantId, quantity: qty }],
      });
      hapticNotify("success");
      pushToast({ title: t("qrOrderAdded"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["qr-bill", session.id] });
    } catch (err) {
      hapticNotify("error");
      pushToast({
        title: err instanceof Error ? err.message : t("submitError"),
        variant: "error",
      });
    }
  };

  const activeVariantDish = (menuQuery.data ?? [])
    .flatMap((c) => c.items)
    .find((i) => i.id === variantItemId);

  return (
    <div className="space-y-4 p-4 pb-10">
      <Card className="bg-milliy-pattern">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="accent">
              <QrCode className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              QR #{session.id}
            </Badge>
            {session.physical_call_button ? (
              <Badge variant="outline">{t("callButtonBadge")}</Badge>
            ) : null}
          </div>
          <CardTitle className="text-xl">{spaceName}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3">
          <Button
            variant="default"
            disabled={callingBusy}
            onClick={() => void handleCall("waiter")}
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {t("callWaiterBtn")}
          </Button>
          <Button
            variant="outline"
            disabled={callingBusy}
            onClick={() => void handleCall("bill")}
          >
            <Receipt className="h-4 w-4" aria-hidden="true" />
            {t("askBillBtn")}
          </Button>
        </CardContent>
      </Card>

      {/* Running Session Bill (display-only) */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{t("sessionBillTitle")}</CardTitle>
            <PriceTag tiyin={billQuery.data?.total_tiyin ?? 0} className="text-lg" />
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {billQuery.data && billQuery.data.orders.length > 0 ? (
            billQuery.data.orders.map((ord) => (
              <div
                key={ord.id}
                className="flex items-center justify-between text-xs"
              >
                <span>
                  #{ord.id} ({ord.items.length})
                </span>
                <div className="flex items-center gap-2">
                  <StatusBadge status={ord.status} />
                  <PriceTag tiyin={ord.total_tiyin} className="text-xs" />
                </div>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">{t("qrNoOrdersYet")}</p>
          )}
        </CardContent>
      </Card>

      {/* Quick Menu Add */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-bold">{t("qrAddDishTitle")}</h2>
        {(menuQuery.data ?? []).map((cat) =>
          cat.items
            .filter((item) => !item.requires_preorder && !item.price_on_request)
            .slice(0, 4)
            .map((item) => {
              const dishName =
                pickLocalizedText(locale, {
                  uz: item.name_uz,
                  ru: item.name_ru,
                  en: item.name_en,
                }) ?? item.name_uz;
              const hasVariants = item.variants.length > 0;
              return (
                <MenuItemCard
                  key={item.id}
                  item={{
                    name: dishName,
                    unit: item.unit,
                    unitLabel: item.unit_label,
                    priceTiyin: hasVariants
                      ? item.variants[0]?.price_tiyin
                      : item.price_tiyin,
                    hasVariants,
                    isPopular: item.is_popular,
                  }}
                  variantsButtonLabel={t("chooseVariantBtn")}
                  onOpenVariants={
                    hasVariants ? () => setVariantItemId(item.id) : undefined
                  }
                  onQuantityChange={
                    !hasVariants
                      ? (qty) => {
                          if (qty > 0) {
                            void handleQuickAddOrder(
                              item.id,
                              null,
                              item.unit === "kg" ? 0.5 : 1,
                            );
                          }
                        }
                      : undefined
                  }
                />
              );
            }),
        )}
      </section>

      <VariantSheet
        open={Boolean(activeVariantDish)}
        onClose={() => setVariantItemId(null)}
        title={
          activeVariantDish
            ? (pickLocalizedText(locale, {
                uz: activeVariantDish.name_uz,
                ru: activeVariantDish.name_ru,
                en: activeVariantDish.name_en,
              }) ?? activeVariantDish.name_uz)
            : ""
        }
        variants={
          activeVariantDish?.variants.map((v) => ({
            id: v.id,
            label: v.label,
            priceTiyin: v.price_tiyin,
          })) ?? []
        }
        onSelect={(variant: DishVariantOption) => {
          if (activeVariantDish) {
            void handleQuickAddOrder(
              activeVariantDish.id,
              Number(variant.id),
              1,
            );
          }
        }}
      />
    </div>
  );
}
