"use client";

import {
  pickLocalizedText,
  type BookingPurpose,
  type BookingRead,
} from "@asr/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Chip,
  DatePicker,
  GuestCounter,
  SpaceCard,
  StatusBadge,
  Stepper,
  TimeSlotGrid,
  useToast,
  type TimeSlotItem,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, MoonStar, UtensilsCrossed } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { PhoneVerifyCard } from "@/components/shared/phone-verify-card";
import { ErrorStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import { Link } from "@/i18n/navigation";
import {
  createBooking,
  fetchPublicSpaces,
  fetchSpacesAvailability,
  fetchVenueSettings,
} from "@/lib/api-client";
import { filterBookableSpaces } from "@/lib/tma-space-helpers";
import { useAuth } from "@/providers/auth-provider";
import { useCart } from "@/providers/cart-provider";
import { useTelegram, useTelegramMainButton } from "@/providers/telegram-provider";

const FALLBACK_HOURS = [
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "19:00",
  "20:00",
  "21:00",
];

function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function TmaBookContent() {
  const locale = useLocale();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const t = useTranslations("tmaFlow");
  const tCommon = useTranslations("common");
  const { accessToken, user } = useAuth();
  const { setLinkedBookingId } = useCart();
  const { hapticImpact, hapticNotify } = useTelegram();
  const { pushToast } = useToast();

  const initialSpaceId = searchParams.get("spaceId")
    ? Number(searchParams.get("spaceId"))
    : null;
  const initialDate = searchParams.get("date") || todayIso();
  const initialTime = searchParams.get("time") || "12:00";
  const initialGuests = Number(searchParams.get("guests") || 6);

  const [step, setStep] = useState(initialSpaceId ? 2 : 0);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [guests, setGuests] = useState(initialGuests);
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(
    initialSpaceId,
  );
  const [purpose, setPurpose] = useState<BookingPurpose>("regular");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createdBooking, setCreatedBooking] = useState<BookingRead | null>(null);

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const availQuery = useQuery({
    queryKey: ["spaces-availability", date, time, guests],
    queryFn: () => fetchSpacesAvailability({ date, time, guests }),
  });

  const publicSpacesQuery = useQuery({
    queryKey: ["public-spaces-all"],
    queryFn: fetchPublicSpaces,
  });

  const spaceImageByCode = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const sp of publicSpacesQuery.data ?? []) {
      map.set(sp.code, sp.media?.[0]?.url ?? null);
    }
    return map;
  }, [publicSpacesQuery.data]);

  const bookableSpaces = useMemo(
    () => filterBookableSpaces(availQuery.data ?? []),
    [availQuery.data],
  );

  const timeSlots: TimeSlotItem[] = useMemo(
    () =>
      FALLBACK_HOURS.map((hm) => ({
        id: hm,
        label: hm,
        available: true,
      })),
    [],
  );

  const canSubmit = Boolean(
    selectedSpaceId && accessToken && user?.phone && user.phone_verified,
  );

  const handleSubmitBooking = useCallback(async () => {
    if (!selectedSpaceId || !accessToken || !user?.phone_verified) {
      pushToast({ title: t("verifyPhoneToBookHint"), variant: "error" });
      return;
    }
    setSubmitting(true);
    try {
      const booking = await createBooking(
        {
          space_id: selectedSpaceId,
          start_at: `${date}T${time}:00+05:00`,
          guests_count: guests,
          purpose,
          comment: comment.trim() || null,
        },
        accessToken,
      );
      setCreatedBooking(booking);
      setLinkedBookingId(booking.id);
      hapticNotify("success");
      await queryClient.invalidateQueries({ queryKey: ["my-bookings"] });
    } catch (err) {
      hapticNotify("error");
      pushToast({
        title: err instanceof Error ? err.message : t("submitError"),
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }, [
    accessToken,
    comment,
    date,
    guests,
    hapticNotify,
    purpose,
    pushToast,
    queryClient,
    selectedSpaceId,
    setLinkedBookingId,
    t,
    time,
    user?.phone_verified,
  ]);

  useTelegramMainButton({
    text: t("submitBookingBtn"),
    visible: step === 2 && !createdBooking,
    disabled: !canSubmit || submitting,
    loading: submitting,
    onClick: () => void handleSubmitBooking(),
  });

  if (createdBooking) {
    return (
      <Card className="bg-milliy-pattern">
        <CardContent className="flex flex-col items-center space-y-4 py-8 text-center">
          <CheckCircle2 className="h-14 w-14 text-primary" aria-hidden="true" />
          <StatusBadge status={createdBooking.status} />
          <h2 className="font-display text-xl font-bold">
            {t("bookingPendingTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("bookingPendingDesc", { id: createdBooking.id })}
          </p>

          <Card className="w-full border-primary/30 bg-card/90">
            <CardContent className="space-y-3 pt-4">
              <p className="font-display text-base font-semibold">
                {t("preorderOfferTitle")}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Link
                  href={`/tma/menu?bookingId=${createdBooking.id}`}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground"
                >
                  <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                  {t("preorderYesBtn")}
                </Link>
                <Link
                  href="/tma/profile"
                  className="flex min-h-[44px] items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground"
                >
                  {t("goToProfileBtn")}
                </Link>
              </div>
            </CardContent>
          </Card>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Stepper
        currentStep={step}
        steps={[
          { id: "when", label: t("bookStep1") },
          { id: "where", label: t("bookStep2") },
          { id: "confirm", label: t("bookStep3") },
        ]}
      />

      {step === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("bookStep1")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <DatePicker
              value={date}
              onChange={setDate}
              locale={locale}
              minDate={todayIso()}
              label={t("dateLabel")}
            />
            <div className="space-y-1.5">
              <p className="text-sm font-medium">{t("timeFilterLabel")}</p>
              <TimeSlotGrid
                slots={timeSlots}
                selectedId={time}
                onSelect={(s) => {
                  hapticImpact("light");
                  setTime(s.id);
                }}
              />
            </div>
            <GuestCounter
              value={guests}
              onChange={setGuests}
              min={1}
              max={72}
              label={t("guestsLabel")}
              unitLabel={t("guestsUnit")}
            />

            {venueQuery.data?.ramadan_mode ? (
              <div className="space-y-2 rounded-lg border border-accent/40 bg-accent/10 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <MoonStar className="h-4 w-4 text-accent" aria-hidden="true" />
                  {t("ramadanPurposeLabel")}
                </p>
                <div className="flex gap-2">
                  <Chip
                    selected={purpose === "regular"}
                    onClick={() => setPurpose("regular")}
                  >
                    {t("purposeRegular")}
                  </Chip>
                  <Chip
                    selected={purpose === "iftar"}
                    onClick={() => setPurpose("iftar")}
                  >
                    {t("purposeIftar")}
                  </Chip>
                </div>
              </div>
            ) : null}

            <Button className="w-full" onClick={() => setStep(1)}>
              {t("nextStepBtn")}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {step === 1 ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Button variant="outline" size="sm" onClick={() => setStep(0)}>
              {t("prevStepBtn")}
            </Button>
            <Badge variant="outline">
              {date} · {time} · {guests} {t("guestsUnit")}
            </Badge>
          </div>

          {availQuery.isLoading ? (
            <LoadingPanel />
          ) : availQuery.isError ? (
            <ErrorStatePanel onRetry={() => void availQuery.refetch()} />
          ) : (
            <div className="space-y-3">
              {bookableSpaces.map((sp) => {
                const name =
                  pickLocalizedText(locale, {
                    uz: sp.name_uz,
                    ru: sp.name_ru,
                    en: sp.name_en,
                  }) ?? sp.name_uz;
                return (
                  <SpaceCard
                    key={sp.id}
                    space={{
                      name,
                      typeLabel: t(`spaceTypes.${sp.type}`),
                      imageUrl: spaceImageByCode.get(sp.code) ?? null,
                      capacityMin: sp.capacity_min,
                      capacityMax: sp.capacity_max,
                      tvInch: sp.tv_inch,
                      smartTv: sp.smart_tv,
                      airConditioning: sp.air_conditioning,
                      callButton: sp.call_button,
                      priceTiyin: sp.price_tiyin,
                    }}
                    mediaTitle={tCommon("mediaPlaceholderTitle")}
                    mediaHint={tCommon("mediaPlaceholderHint")}
                    onRequestLabel={
                      sp.price_tiyin === null ? "" : t("priceNegotiable")
                    }
                    actionLabel={
                      sp.available ? t("selectSpaceBtn") : t("unavailableSpaceBtn")
                    }
                    onSelect={
                      sp.available
                        ? () => {
                            hapticImpact("light");
                            setSelectedSpaceId(sp.id);
                            setStep(2);
                          }
                        : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Button variant="outline" size="sm" onClick={() => setStep(1)}>
              {t("prevStepBtn")}
            </Button>
            <Badge variant="accent">
              {date} · {time} · {guests} {t("guestsUnit")}
            </Badge>
          </div>

          {!user?.phone_verified || !accessToken ? (
            <PhoneVerifyCard />
          ) : (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{t("guestDetailsTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p>
                  <span className="text-muted-foreground">{t("fullNameLabel")}: </span>
                  <span className="font-semibold">{user.full_name}</span>
                </p>
                <p>
                  <span className="text-muted-foreground">{t("phoneLabel")}: </span>
                  <span className="font-semibold tabular-nums">{user.phone}</span>
                </p>
                <textarea
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={t("commentPlaceholder")}
                  className="w-full rounded-md border border-border bg-background p-3 text-sm"
                />
                <Button
                  className="w-full"
                  disabled={!canSubmit || submitting}
                  onClick={() => void handleSubmitBooking()}
                >
                  {t("submitBookingBtn")}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function TmaBookPage() {
  return (
    <Suspense fallback={<LoadingPanel />}>
      <TmaBookContent />
    </Suspense>
  );
}
