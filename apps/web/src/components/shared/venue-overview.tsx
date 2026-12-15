"use client";

import { PAYMENT_METHODS, type PaymentMethod } from "@asr/shared";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Separator } from "@asr/ui";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Banknote, Clock, MapPin, Phone, ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  ApiClientError,
  fetchSystemHealth,
  fetchVenueSettings,
} from "@/lib/api-client";
import { MediaPlaceholder } from "./media-placeholder";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "./state-panels";

function isKnownPaymentMethod(method: string): method is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(method);
}

export function VenueOverview() {
  const locale = useLocale();
  const tPublic = useTranslations("public");
  const tCommon = useTranslations("common");

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const healthQuery = useQuery({
    queryKey: ["system-health"],
    queryFn: fetchSystemHealth,
  });

  if (venueQuery.isLoading) {
    return <LoadingPanel />;
  }

  if (venueQuery.isError) {
    const err = venueQuery.error;
    if (err instanceof ApiClientError && err.status === 404) {
      return (
        <EmptyStatePanel
          title={tPublic("venueDataEmptyTitle")}
          description={tPublic("venueDataEmptyHint")}
        />
      );
    }
    return (
      <ErrorStatePanel
        message={err instanceof Error ? err.message : undefined}
        onRetry={() => void venueQuery.refetch()}
      />
    );
  }

  const venue = venueQuery.data;
  if (!venue) {
    return (
      <EmptyStatePanel
        title={tPublic("venueDataEmptyTitle")}
        description={tPublic("venueDataEmptyHint")}
      />
    );
  }

  const venueSlogan =
    locale === "en"
      ? (venue.slogan_en ?? venue.slogan_uz)
      : locale === "ru"
        ? (venue.slogan_ru ?? venue.slogan_uz)
        : venue.slogan_uz;
  const venueAddress =
    locale === "ru" ? (venue.address_ru ?? venue.address_uz) : venue.address_uz;
  const phonesDisplay =
    venue.phones.length > 0 ? venue.phones.join(" · ") : null;

  const healthStatusLabel = healthQuery.isLoading
    ? tCommon("loading")
    : healthQuery.isError
      ? tCommon("statusOffline")
      : healthQuery.data?.status === "ok"
        ? tCommon("statusOnline")
        : tCommon("statusDegraded");

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-6"
      style={
        {
          "--venue-primary": venue.brand_colors.primary ?? "#1E4D3B",
          "--venue-accent": venue.brand_colors.accent ?? "#C98A3E",
          "--venue-surface": venue.brand_colors.surface ?? "#FAF7F2",
        } as React.CSSProperties
      }
    >
      <Card className="overflow-hidden">
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="accent">{tPublic("badge")}</Badge>
            <Badge variant="outline">
              {tCommon("apiStatus")}: {healthStatusLabel}
            </Badge>
          </div>
          <CardTitle className="text-2xl sm:text-3xl">
            {venue.name || tPublic("heroTitleFallback")}
          </CardTitle>
          <CardDescription className="max-w-2xl text-base">
            {venueSlogan ?? tPublic("heroSubtitle")}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <MediaPlaceholder />
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/40 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{tPublic("workingHoursLabel")}</span>
              </div>
              <p className="mt-1 text-base font-medium">
                {tPublic("workingHoursValue", {
                  open: venue.work_start,
                  close: venue.work_end,
                })}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {tPublic("timezoneNotice", { timezone: venue.timezone })}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Banknote className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>{tPublic("depositTitle")}</span>
                </div>
                {!venue.deposit_required ? (
                  <Badge variant="secondary">
                    <ShieldCheck className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {tPublic("noDepositBadge")}
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                {tPublic("inVenuePaymentOnly")}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {venue.payment_methods.map((method) => (
                  <Badge key={method} variant="outline">
                    {isKnownPaymentMethod(method)
                      ? tPublic(`paymentMethods.${method}`)
                      : method}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{tPublic("seatingTitle")}</CardTitle>
            <CardDescription>{tPublic("seatingDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3">
              {(["sori", "xontaxta", "divan", "stolStul"] as const).map(
                (styleKey) => (
                  <div
                    key={styleKey}
                    className="rounded-lg border border-border bg-muted/30 px-3 py-3 text-sm font-medium"
                  >
                    {tPublic(`seatingStyles.${styleKey}`)}
                  </div>
                ),
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{tPublic("contactTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Phone className="h-4 w-4" aria-hidden="true" />
                {tPublic("phoneLabel")}
              </span>
              <span className="font-medium text-right">
                {phonesDisplay ?? tCommon("notProvided")}
              </span>
            </div>
            <Separator />
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-muted-foreground">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {tPublic("addressLabel")}
              </span>
              <span className="font-medium text-right">
                {venueAddress ?? tCommon("notProvided")}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
