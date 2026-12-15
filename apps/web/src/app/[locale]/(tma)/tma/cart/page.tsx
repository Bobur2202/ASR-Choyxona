"use client";

import { PAYMENT_METHODS, type OrderRead, type PaymentMethod } from "@asr/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Chip,
  PriceTag,
  QuantityStepper,
  Separator,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PhoneVerifyCard } from "@/components/shared/phone-verify-card";
import { EmptyStatePanel } from "@/components/shared/state-panels";
import { Link } from "@/i18n/navigation";
import {
  createOrder,
  fetchMyBookings,
  fetchVenueSettings,
} from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";
import { useCart } from "@/providers/cart-provider";
import { useTelegram } from "@/providers/telegram-provider";

function isKnownPayment(val: string): val is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(val);
}

export default function TmaCartPage() {
  const t = useTranslations("tmaFlow");
  const tPublic = useTranslations("public");
  const queryClient = useQueryClient();
  const { accessToken } = useAuth();
  const {
    lines,
    linkedBookingId,
    setLinkedBookingId,
    setItemQuantity,
    clearCart,
    totalTiyin,
    hasPreorderOnlyItems,
  } = useCart();
  const { hapticNotify } = useTelegram();
  const { pushToast } = useToast();

  const [orderMode, setOrderMode] = useState<"preorder" | "takeaway">(
    linkedBookingId || hasPreorderOnlyItems ? "preorder" : "takeaway",
  );
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<OrderRead | null>(null);

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const bookingsQuery = useQuery({
    queryKey: ["my-bookings", accessToken],
    queryFn: () => fetchMyBookings(accessToken!),
    enabled: Boolean(accessToken),
  });

  const activeBookings = (bookingsQuery.data ?? []).filter(
    (b) => b.status === "pending" || b.status === "confirmed",
  );

  const handleSubmitOrder = async () => {
    if (!accessToken) {
      pushToast({ title: t("verifyPhoneToOrderHint"), variant: "error" });
      return;
    }
    if (orderMode === "preorder" && !linkedBookingId) {
      pushToast({ title: t("selectBookingForPreorder"), variant: "error" });
      return;
    }

    setSubmitting(true);
    try {
      const order = await createOrder(
        {
          type: orderMode,
          booking_id: orderMode === "preorder" ? linkedBookingId : null,
          notes: notes.trim() || null,
          items: lines.map((line) => ({
            item_id: line.itemId,
            variant_id: line.variantId,
            quantity: line.quantity,
          })),
        },
        accessToken,
      );
      setCreatedOrder(order);
      clearCart();
      hapticNotify("success");
      await queryClient.invalidateQueries({ queryKey: ["my-orders"] });
    } catch (err) {
      hapticNotify("error");
      pushToast({
        title: err instanceof Error ? err.message : t("submitError"),
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (createdOrder) {
    return (
      <Card className="bg-milliy-pattern">
        <CardContent className="flex flex-col items-center space-y-4 py-8 text-center">
          <CheckCircle2 className="h-12 w-12 text-primary" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold">
            {t("orderCreatedTitle", { id: createdOrder.id })}
          </h2>
          <PriceTag tiyin={createdOrder.total_tiyin} className="text-lg" />
          <p className="text-xs text-muted-foreground">
            {tPublic("inVenuePaymentOnly")}
          </p>
          <Link href="/tma/profile" className="w-full">
            <Button className="w-full">{t("goToProfileBtn")}</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="space-y-4">
        <EmptyStatePanel
          title={t("cartEmptyTitle")}
          description={t("cartEmptyHint")}
        />
        <Link href="/tma/menu">
          <Button className="w-full">{t("ctaMenu")}</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("cartTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {lines.map((line) => (
            <div
              key={line.key}
              className="flex items-center justify-between gap-2 border-b border-border/60 pb-3 last:border-b-0 last:pb-0"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{line.name}</p>
                {line.variantLabel ? (
                  <p className="text-xs text-muted-foreground">
                    {line.variantLabel}
                  </p>
                ) : null}
                <PriceTag
                  tiyin={line.unitPriceTiyin}
                  className="text-xs text-muted-foreground"
                />
              </div>
              <QuantityStepper
                value={line.quantity}
                onChange={(qty) =>
                  setItemQuantity(
                    {
                      itemId: line.itemId,
                      variantId: line.variantId,
                      name: line.name,
                      variantLabel: line.variantLabel,
                      unit: line.unit,
                      unitPriceTiyin: line.unitPriceTiyin,
                      requiresPreorder: line.requiresPreorder,
                    },
                    qty,
                  )
                }
                step={line.unit === "kg" ? 0.5 : 1}
                unitLabel={line.unit === "kg" ? "kg" : undefined}
              />
            </div>
          ))}

          <Separator />
          <div className="flex items-center justify-between pt-1">
            <span className="text-sm font-medium">{t("cartTotalLabel")}</span>
            <PriceTag tiyin={totalTiyin} className="text-lg" />
          </div>
        </CardContent>
      </Card>

      {/* Order mode: Preorder linked to booking vs Takeaway */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("orderTypeTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Chip
              selected={orderMode === "preorder"}
              onClick={() => setOrderMode("preorder")}
            >
              {t("orderTypePreorder")}
            </Chip>
            <Chip
              selected={orderMode === "takeaway"}
              disabled={hasPreorderOnlyItems}
              onClick={() => setOrderMode("takeaway")}
            >
              {t("orderTypeTakeaway")}
            </Chip>
          </div>

          {hasPreorderOnlyItems ? (
            <Alert>{t("preorderOnlyNotice")}</Alert>
          ) : null}

          {orderMode === "preorder" ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {t("linkBookingLabel")}
              </p>
              {activeBookings.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {activeBookings.map((b) => (
                    <Chip
                      key={b.id}
                      selected={linkedBookingId === b.id}
                      onClick={() => setLinkedBookingId(b.id)}
                    >
                      #{b.id} ·{" "}
                      {new Date(b.start_at).toLocaleDateString("en-CA", {
                        timeZone: "Asia/Tashkent",
                      })}
                    </Chip>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("noActiveBookingsForPreorder")}
                </p>
              )}
            </div>
          ) : null}

          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("commentPlaceholder")}
            className="w-full rounded-md border border-border bg-background p-3 text-sm"
          />
        </CardContent>
      </Card>

      {/* No online payment notice */}
      <Card>
        <CardContent className="space-y-2 pt-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Banknote className="h-4 w-4 text-primary" aria-hidden="true" />
            {t("payAtVenueTitle")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(venueQuery.data?.payment_methods ?? []).map((method) => (
              <Badge key={method} variant="outline">
                {isKnownPayment(method)
                  ? tPublic(`paymentMethods.${method}`)
                  : method}
              </Badge>
            ))}
          </div>
        </CardContent>
      </Card>

      {!accessToken ? (
        <PhoneVerifyCard />
      ) : (
        <Button
          className="w-full"
          size="lg"
          disabled={submitting || (orderMode === "preorder" && !linkedBookingId)}
          onClick={() => void handleSubmitOrder()}
        >
          {t("submitOrderBtn")}
        </Button>
      )}
    </div>
  );
}
