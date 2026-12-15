"use client";

import { normalizeUzPhone, type EventRequestRead } from "@asr/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  GuestCounter,
  useToast,
} from "@asr/ui";
import { CheckCircle2, PartyPopper } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { createEventRequest } from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";
import { useTelegram } from "@/providers/telegram-provider";

export function EventRequestForm({
  spaceId,
  spaceName,
  defaultGuests = 30,
  onSuccess,
}: {
  spaceId?: number | null;
  spaceName?: string;
  defaultGuests?: number;
  onSuccess?: (created: EventRequestRead) => void;
}) {
  const t = useTranslations("tmaFlow");
  const { user } = useAuth();
  const { hapticNotify } = useTelegram();
  const { pushToast } = useToast();

  const [eventType, setEventType] = useState("");
  const [eventDate, setEventDate] = useState("2026-12-25");
  const [guestsCount, setGuestsCount] = useState(defaultGuests);
  const [name, setName] = useState(user?.full_name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "+998");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<EventRequestRead | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const normalizedPhone = normalizeUzPhone(phone);
    if (!normalizedPhone) {
      pushToast({ title: t("invalidPhone"), variant: "error" });
      return;
    }
    if (!eventType.trim() || !name.trim()) {
      pushToast({ title: t("fillRequiredFields"), variant: "error" });
      return;
    }

    setSubmitting(true);
    try {
      const created = await createEventRequest({
        space_id: spaceId ?? null,
        event_type: eventType.trim(),
        event_date: eventDate,
        guests_count: guestsCount,
        name: name.trim(),
        phone: normalizedPhone,
        comment: comment.trim() || null,
      });
      setSubmitted(created);
      hapticNotify("success");
      pushToast({ title: t("eventSubmittedTitle"), variant: "success" });
      onSuccess?.(created);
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

  if (submitted) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center space-y-3 py-8 text-center">
          <CheckCircle2 className="h-12 w-12 text-primary" aria-hidden="true" />
          <h3 className="font-display text-lg font-semibold">
            {t("eventSubmittedTitle")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("eventSubmittedHint", { id: submitted.id })}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <Badge variant="accent">
            <PartyPopper className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t("priceNegotiable")}
          </Badge>
          {spaceName ? (
            <span className="text-xs font-medium text-muted-foreground">
              {spaceName}
            </span>
          ) : null}
        </div>
        <CardTitle>{t("eventFormTitle")}</CardTitle>
        <CardDescription>{t("eventFormSubtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("eventTypeLabel")}
            </label>
            <input
              type="text"
              required
              value={eventType}
              onChange={(e) => setEventType(e.target.value)}
              placeholder={t("eventTypePlaceholder")}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("dateLabel")}
            </label>
            <input
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            />
          </div>

          <GuestCounter
            value={guestsCount}
            onChange={setGuestsCount}
            min={5}
            max={200}
            label={t("guestsLabel")}
            unitLabel={t("guestsUnit")}
          />

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("fullNameLabel")}
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("fullNamePlaceholder")}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("phoneLabel")}
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+998901234567"
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("commentLabel")}
            </label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={t("commentPlaceholder")}
              className="w-full rounded-md border border-border bg-background p-3 text-sm"
            />
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {t("submitEventBtn")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
