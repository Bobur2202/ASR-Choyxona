"use client";

import {
  pickLocalizedText,
  type BookingPurpose,
  type BookingRead,
  type VenueSettings,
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
  useToast,
} from "@asr/ui";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CreditCard, MoonStar, Send } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { PhoneVerifyCard } from "@/components/shared/phone-verify-card";
import { ErrorStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import { Link } from "@/i18n/navigation";
import { todayTashkentIso } from "@/lib/admin-utils";
import { createBooking, fetchPublicSpaces, fetchSpacesAvailability } from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";

const BOOK_HOURS = [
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

function BookingFlowInner({
  venue,
  defaultPurpose = "regular",
}: {
  venue: VenueSettings | null;
  defaultPurpose?: BookingPurpose;
}) {
  const locale = useLocale();
  const searchParams = useSearchParams();
  const tFlow = useTranslations("tmaFlow");
  const tPublic = useTranslations("public");
  const tWeb = useTranslations("web");
  const tCommon = useTranslations("common");
  const { pushToast } = useToast();
  const { accessToken, user } = useAuth();

  const initialSpaceId = searchParams.get("spaceId")
    ? Number(searchParams.get("spaceId"))
    : null;
  const initialDate = searchParams.get("date") || todayTashkentIso();
  const initialTime = searchParams.get("time") || "18:00";
  const initialGuests = Number(searchParams.get("guests") || 6);

  const [step, setStep] = useState(initialSpaceId ? 2 : 0);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [guests, setGuests] = useState(initialGuests);
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(
    initialSpaceId,
  );
  const [purpose, setPurpose] = useState<BookingPurpose>(
    (searchParams.get("purpose") as BookingPurpose | null) || defaultPurpose,
  );
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createdBooking, setCreatedBooking] = useState<BookingRead | null>(null);

  const availQuery = useQuery({
    queryKey: ["web-book-avail", date, time, guests],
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
    () =>
      (availQuery.data ?? []).filter(
        (s) =>
          s.booking_mode !== "event_request" &&
          s.booking_mode !== "info_only" &&
          !s.requires_event_request,
      ),
    [availQuery.data],
  );

  const selectedSpace = bookableSpaces.find((s) => s.id === selectedSpaceId);

  const telegramBotUsername =
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ||
    venue?.telegram?.[0]?.replace(/^@/, "") ||
    "";
  const telegramDeepLink = telegramBotUsername
    ? `https://t.me/${telegramBotUsername}?start=book`
    : venue?.telegram?.[0] || "https://t.me";

  const handleSubmit = async () => {
    if (!accessToken || !user?.phone_verified || !selectedSpaceId) return;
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
      pushToast({ title: tFlow("bookingPendingTitle"), variant: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : tFlow("submitError"),
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (createdBooking) {
    return (
      <Card>
        <CardContent className="space-y-4 py-8 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-primary" />
          <StatusBadge status={createdBooking.status} />
          <h2 className="font-display text-2xl font-bold text-primary">
            {tFlow("bookingPendingTitle")}
          </h2>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">
            {tFlow("bookingPendingDesc", { id: createdBooking.id })}
          </p>
          <div className="mx-auto max-w-md rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            {tFlow("payAtVenueTitle")} — {tPublic("inVenuePaymentOnly")}
          </div>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href="/profil"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              {tFlow("goToProfileBtn")}
            </Link>
            <Link
              href="/menyu"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-border px-5 text-sm font-medium hover:bg-muted"
            >
              {tFlow("ctaMenu")}
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="space-y-0.5 text-sm">
          <p className="font-semibold">{tWeb("telegramBookHint")}</p>
          <p className="text-xs text-muted-foreground">
            {tPublic("noDepositBadge")} · {tFlow("payAtVenueTitle")}
          </p>
        </div>
        <a
          href={telegramDeepLink}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 text-sm font-semibold text-primary hover:bg-primary/15"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {tWeb("bookViaTelegramBtn")}
        </a>
      </div>

      <Stepper
        currentStep={step}
        steps={[
          { id: "when", label: tFlow("bookStep1") },
          { id: "space", label: tFlow("bookStep2") },
          { id: "confirm", label: tFlow("bookStep3") },
        ]}
      />

      {step === 0 ? (
        <Card>
          <CardContent className="space-y-5 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <DatePicker
                value={date}
                onChange={setDate}
                minDate={todayTashkentIso()}
                label={tFlow("dateLabel")}
              />
              <GuestCounter
                value={guests}
                onChange={setGuests}
                min={1}
                max={40}
                label={tFlow("guestsLabel")}
                unitLabel={tFlow("guestsUnit")}
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {tFlow("timeFilterLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                {BOOK_HOURS.map((h) => (
                  <Chip key={h} selected={time === h} onClick={() => setTime(h)}>
                    {h}
                  </Chip>
                ))}
              </div>
            </div>

            {venue?.ramadan_mode ? (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <MoonStar className="h-3.5 w-3.5 text-accent" />
                  {tFlow("ramadanPurposeLabel")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Chip
                    selected={purpose === "regular"}
                    onClick={() => setPurpose("regular")}
                  >
                    {tFlow("purposeRegular")}
                  </Chip>
                  <Chip
                    selected={purpose === "iftar"}
                    onClick={() => setPurpose("iftar")}
                  >
                    {tFlow("purposeIftar")}
                  </Chip>
                </div>
              </div>
            ) : null}

            <Button size="lg" onClick={() => setStep(1)}>
              {tFlow("nextStepBtn")}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {step === 1 ? (
        <div className="space-y-4">
          {availQuery.isLoading ? (
            <LoadingPanel />
          ) : availQuery.isError ? (
            <ErrorStatePanel onRetry={() => void availQuery.refetch()} />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {bookableSpaces.map((sp) => {
                const spName =
                  pickLocalizedText(locale, {
                    uz: sp.name_uz,
                    ru: sp.name_ru,
                    en: sp.name_en,
                  }) ?? sp.name_uz;
                return (
                  <SpaceCard
                    key={sp.id}
                    space={{
                      name: spName,
                      typeLabel: tFlow(`spaceTypes.${sp.type}`),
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
                    capacityUnit={tFlow("guestsUnit")}
                    onRequestLabel={
                      sp.price_tiyin === null ? "" : tFlow("priceNegotiable")
                    }
                    actionLabel={
                      sp.available
                        ? tFlow("selectSpaceBtn")
                        : tFlow("unavailableSpaceBtn")
                    }
                    onSelect={
                      sp.available
                        ? () => {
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
          <Button variant="outline" onClick={() => setStep(0)}>
            {tFlow("prevStepBtn")}
          </Button>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {selectedSpace
                  ? (pickLocalizedText(locale, {
                      uz: selectedSpace.name_uz,
                      ru: selectedSpace.name_ru,
                      en: selectedSpace.name_en,
                    }) ?? selectedSpace.name_uz)
                  : `#${selectedSpaceId}`}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p>
                {date} · {time} · {guests} {tFlow("guestsUnit")}
              </p>
              {purpose === "iftar" ? (
                <Badge variant="accent">{tFlow("purposeIftar")}</Badge>
              ) : null}
              <div className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                <CreditCard className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>
                  {tFlow("payAtVenueTitle")} — {tPublic("noDepositBadge")}
                </span>
              </div>
            </CardContent>
          </Card>

          {!user?.phone_verified ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {tFlow("verifyPhoneToBookHint")}
              </p>
              <PhoneVerifyCard />
            </div>
          ) : (
            <Card>
              <CardContent className="space-y-4 p-5 text-sm">
                <p>
                  <span className="text-muted-foreground">
                    {tFlow("fullNameLabel")}:
                  </span>{" "}
                  <strong>{user.full_name}</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">
                    {tFlow("phoneLabel")}:
                  </span>{" "}
                  <strong>{user.phone}</strong>
                </p>
                <textarea
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={tFlow("commentPlaceholder")}
                  className="w-full rounded-md border border-border bg-background p-2.5 text-sm"
                />
                <div className="flex flex-wrap gap-3">
                  <Button variant="outline" onClick={() => setStep(1)}>
                    {tFlow("prevStepBtn")}
                  </Button>
                  <Button
                    size="lg"
                    disabled={submitting || !selectedSpaceId}
                    onClick={() => void handleSubmit()}
                  >
                    {tFlow("submitBookingBtn")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function PublicBookingFlow({
  venue,
  defaultPurpose = "regular",
}: {
  venue: VenueSettings | null;
  defaultPurpose?: BookingPurpose;
}) {
  return (
    <Suspense fallback={<LoadingPanel />}>
      <BookingFlowInner venue={venue} defaultPurpose={defaultPurpose} />
    </Suspense>
  );
}
