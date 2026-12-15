"use client";

import {
  Badge,
  BottomSheet,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DatePicker,
  EmptyState,
  ErrorState,
  FilterChipGroup,
  GuestCounter,
  MediaPlaceholder,
  MenuItemCard,
  PriceTag,
  QuantityStepper,
  Separator,
  Skeleton,
  SpaceCard,
  StatusBadge,
  Stepper,
  TimeSlotGrid,
  VariantSheet,
  useToast,
  type DishVariantOption,
  type DomainStatus,
  type TimeSlotItem,
} from "@asr/ui";
import { Moon, Palette, Smartphone, Sparkles, Sun } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { useTelegram } from "@/providers/telegram-provider";

const SAMPLE_SLOTS: TimeSlotItem[] = [
  { id: "11:00", label: "11:00", available: true, remainingUnits: 12 },
  { id: "11:30", label: "11:30", available: true, remainingUnits: 10 },
  { id: "12:00", label: "12:00", available: false },
  { id: "12:30", label: "12:30", available: true, remainingUnits: 6 },
  { id: "13:00", label: "13:00", available: true, remainingUnits: 18 },
  { id: "18:00", label: "18:00", available: true, remainingUnits: 4 },
];

const SAMPLE_VARIANTS: DishVariantOption[] = [
  { id: "v-05", label: "0.5 kg", priceTiyin: 14_000_000 },
  { id: "v-07", label: "0.7 kg", priceTiyin: 19_600_000 },
  { id: "v-10", label: "1 kg", priceTiyin: 28_000_000 },
];

const ALL_STATUSES: DomainStatus[] = [
  "pending",
  "confirmed",
  "seated",
  "new",
  "accepted",
  "cooking",
  "ready",
  "served",
  "completed",
  "cancelled",
  "no_show",
];

export default function DesignSystemPage() {
  const locale = useLocale();
  const t = useTranslations("design");
  const tCommon = useTranslations("common");
  const { theme, setTheme, isTelegram, hapticImpact, hapticNotify } = useTelegram();
  const { pushToast } = useToast();

  const [stepIndex, setStepIndex] = useState(1);
  const [filterKey, setFilterKey] = useState<"all" | "rooms" | "vip" | "sori">("all");
  const [selectedDate, setSelectedDate] = useState("2026-12-10");
  const [selectedSlot, setSelectedSlot] = useState<string | null>("12:30");
  const [guests, setGuests] = useState(8);
  const [kgQty, setKgQty] = useState(1.5);
  const [variantSheetOpen, setVariantSheetOpen] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<string | number>("v-07");
  const [bottomSheetOpen, setBottomSheetOpen] = useState(false);

  return (
    <div className="space-y-8 pb-12">
      {/* Header & Theme Switch */}
      <Card className="bg-milliy-pattern overflow-hidden">
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Badge variant="accent">
              <Palette className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t("badge")}
            </Badge>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={theme === "light" ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  hapticImpact("light");
                  setTheme("light");
                }}
              >
                <Sun className="h-4 w-4" aria-hidden="true" />
                {t("lightMode")}
              </Button>
              <Button
                variant={theme === "dark" ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  hapticImpact("light");
                  setTheme("dark");
                }}
              >
                <Moon className="h-4 w-4" aria-hidden="true" />
                {t("darkMode")}
              </Button>
            </div>
          </div>

          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground sm:text-base">
              {t("subtitle")}
            </p>
          </div>
        </CardHeader>
      </Card>

      {/* Tokens: Colors & Typography */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">{t("tokensTitle")}</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-lg border border-border bg-background p-4">
            <div className="h-10 rounded-md border border-border bg-background" />
            <p className="mt-2 text-xs font-semibold">--color-background</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="h-10 rounded-md bg-primary" />
            <p className="mt-2 text-xs font-semibold">--color-primary</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="h-10 rounded-md bg-accent" />
            <p className="mt-2 text-xs font-semibold">--color-accent</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="h-10 rounded-md bg-secondary" />
            <p className="mt-2 text-xs font-semibold">--color-secondary</p>
          </div>
        </div>

        <Card>
          <CardContent className="space-y-3 pt-6">
            <p className="font-display text-2xl font-bold">
              {t("typographySampleTitle")}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("typographySampleBody")}
            </p>
            <Separator />
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="default">Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="accent">Accent</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
              <LanguageSwitcher />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Booking Controls: Stepper, FilterChips, DatePicker, TimeSlotGrid, GuestCounter */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">
          {t("bookingControlsTitle")}
        </h2>
        <Card>
          <CardContent className="space-y-6 pt-6">
            <Stepper
              currentStep={stepIndex}
              steps={[
                { id: "s1", label: t("stepperStep1") },
                { id: "s2", label: t("stepperStep2") },
                { id: "s3", label: t("stepperStep3") },
                { id: "s4", label: t("stepperStep4") },
              ]}
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              >
                -1
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStepIndex((prev) => Math.min(3, prev + 1))}
              >
                +1
              </Button>
            </div>

            <FilterChipGroup
              value={filterKey}
              onChange={(next) => {
                hapticImpact("light");
                setFilterKey(next);
              }}
              options={[
                { value: "all", label: t("filterAll") },
                { value: "rooms", label: t("filterRooms") },
                { value: "vip", label: t("filterVip") },
                { value: "sori", label: t("filterSori") },
              ]}
            />

            <DatePicker
              value={selectedDate}
              onChange={setSelectedDate}
              locale={locale}
              minDate="2026-12-07"
            />

            <TimeSlotGrid
              slots={SAMPLE_SLOTS}
              selectedId={selectedSlot}
              onSelect={(slot) => {
                hapticImpact("light");
                setSelectedSlot(slot.id);
              }}
            />

            <GuestCounter value={guests} onChange={setGuests} />
          </CardContent>
        </Card>
      </section>

      {/* SpaceCard + MediaPlaceholder */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">{t("spacesTitle")}</h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <SpaceCard
            space={{
              name: t("sampleSpace1Title"),
              typeLabel: "VIP",
              capacityMin: 12,
              capacityMax: 20,
              seatingLabels: ["Xontaxta", "Divan"],
              tvInch: null,
              smartTv: true,
              airConditioning: null,
              callButton: true,
              priceTiyin: null,
              notes: t("sampleSpace1Notes"),
            }}
            mediaTitle={tCommon("mediaPlaceholderTitle")}
            mediaHint={tCommon("mediaPlaceholderHint")}
            onRequestLabel={t("priceOnRequestLabel")}
            onSelect={() => {
              hapticNotify("success");
              pushToast({
                title: t("toastSampleTitle"),
                description: t("toastSampleDesc"),
                variant: "success",
              });
            }}
          />

          <SpaceCard
            space={{
              name: t("sampleSpace2Title"),
              typeLabel: "Pool",
              capacityMin: 1,
              capacityMax: 72,
              seatingLabels: ["Stol-stul"],
              tvInch: 65,
              smartTv: true,
              airConditioning: true,
              callButton: false,
              priceTiyin: 2_400_000,
              notes: t("sampleSpace2Notes"),
            }}
            mediaTitle={tCommon("mediaPlaceholderTitle")}
            mediaHint={tCommon("mediaPlaceholderHint")}
            onSelect={() => setBottomSheetOpen(true)}
          />
        </div>
      </section>

      {/* MenuItemCard, QuantityStepper (0.5 step), VariantSheet, PriceTag */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">{t("menuTitle")}</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <MenuItemCard
            item={{
              name: t("sampleDish1Title"),
              unit: "kg",
              unitLabel: "1 kg",
              priceTiyin: 28_000_000,
              isPopular: true,
              requiresPreorder: true,
            }}
            quantity={kgQty}
            onQuantityChange={setKgQty}
          />
          <MenuItemCard
            item={{
              name: t("sampleDish2Title"),
              unit: "portion",
              unitLabel: "0.7 / standart",
              priceTiyin: 3_600_000,
              hasVariants: true,
            }}
            onOpenVariants={() => setVariantSheetOpen(true)}
          />
        </div>

        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <div className="flex items-center gap-4">
              <PriceTag tiyin={2_400_000} />
              <PriceTag tiyin={null} priceOnRequest onRequestLabel={t("priceOnRequestLabel")} />
            </div>
            <QuantityStepper
              value={kgQty}
              onChange={setKgQty}
              step={0.5}
              unitLabel="kg"
            />
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setVariantSheetOpen(true)}>
                {t("openSheetBtn")}
              </Button>
              <Button variant="secondary" onClick={() => setBottomSheetOpen(true)}>
                {t("openCustomSheetBtn")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* StatusBadge, Skeleton, EmptyState, ErrorState, Toast, Telegram Bridge */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">
          {t("statusesAndFeedbackTitle")}
        </h2>
        <Card>
          <CardContent className="space-y-6 pt-6">
            <div className="flex flex-wrap gap-2">
              {ALL_STATUSES.map((st) => (
                <StatusBadge key={st} status={st} />
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <MediaPlaceholder
                title={tCommon("mediaPlaceholderTitle")}
                hint={tCommon("mediaPlaceholderHint")}
              />
              <div className="space-y-3">
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-24 w-full" />
                <Button
                  variant="accent"
                  onClick={() => {
                    hapticNotify("success");
                    pushToast({
                      title: t("toastSampleTitle"),
                      description: t("toastSampleDesc"),
                      variant: "success",
                    });
                  }}
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {t("triggerToastBtn")}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <EmptyState
                title={tCommon("emptyTitle")}
                description={tCommon("emptyDescription")}
              />
              <ErrorState
                title={tCommon("errorTitle")}
                message={tCommon("errorFallback")}
                retryLabel={tCommon("retry")}
                onRetry={() =>
                  pushToast({ title: tCommon("retry"), variant: "info" })
                }
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-primary" aria-hidden="true" />
              {t("telegramTitle")}
            </CardTitle>
            <CardDescription>{t("telegramHint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <Badge variant={isTelegram ? "accent" : "outline"}>
              {isTelegram ? "Telegram WebApp" : "Browser Preview"}
            </Badge>
            <Button
              variant="outline"
              onClick={() => {
                hapticImpact("medium");
                pushToast({
                  title: "HapticFeedback",
                  description: t("telegramHint"),
                  variant: "info",
                });
              }}
            >
              {t("telegramButtonTest")}
            </Button>
          </CardContent>
        </Card>
      </section>

      <VariantSheet
        open={variantSheetOpen}
        onClose={() => setVariantSheetOpen(false)}
        title={t("sampleDish1Title")}
        variants={SAMPLE_VARIANTS}
        selectedId={selectedVariant}
        onSelect={(variant) => {
          setSelectedVariant(variant.id);
          pushToast({ title: variant.label, variant: "success" });
        }}
      />

      <BottomSheet
        open={bottomSheetOpen}
        onClose={() => setBottomSheetOpen(false)}
        title={t("sampleSpace2Title")}
        description={t("sampleSpace2Notes")}
      >
        <div className="space-y-4">
          <GuestCounter value={guests} onChange={setGuests} />
          <Button className="w-full" onClick={() => setBottomSheetOpen(false)}>
            {t("openCustomSheetBtn")}
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
