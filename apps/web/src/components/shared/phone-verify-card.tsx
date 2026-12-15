"use client";

import { normalizeUzPhone } from "@asr/shared";
import { Button, Card, CardContent, CardHeader, CardTitle, useToast } from "@asr/ui";
import { ExternalLink, Phone, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  linkVerifiedPhone,
  requestOtp,
  verifyOtp,
} from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";
import { useTelegram } from "@/providers/telegram-provider";

export function PhoneVerifyCard({
  initialPhone = "",
  initialFullName = "",
  onVerified,
}: {
  initialPhone?: string;
  initialFullName?: string;
  onVerified?: (verifiedPhone: string) => void;
}) {
  const t = useTranslations("tmaFlow");
  const { accessToken, user, setSession } = useAuth();
  const { isTelegram, requestTelegramContact, hapticNotify } = useTelegram();
  const { pushToast } = useToast();

  const [phoneInput, setPhoneInput] = useState(initialPhone || user?.phone || "+998");
  const [fullName, setFullName] = useState(initialFullName || user?.full_name || "");
  const [otpCode, setOtpCode] = useState("");
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [otpRequested, setOtpRequested] = useState(false);
  const [busy, setBusy] = useState(false);

  const normalizedPhone = normalizeUzPhone(phoneInput);

  const handleRequestContact = async () => {
    const shared = await requestTelegramContact();
    if (shared) {
      const normalized = normalizeUzPhone(shared);
      if (normalized) {
        setPhoneInput(normalized);
        pushToast({ title: normalized, variant: "info" });
      }
    }
  };

  const handleRequestOtp = async () => {
    if (!normalizedPhone) {
      pushToast({ title: t("invalidPhone"), variant: "error" });
      return;
    }
    setBusy(true);
    try {
      const res = await requestOtp({
        phone: normalizedPhone,
        channel: "telegram",
      });
      setDeepLink(res.deep_link ?? null);
      setOtpRequested(true);
      hapticNotify("success");
      pushToast({ title: t("otpSent"), variant: "success" });
    } catch (err) {
      hapticNotify("error");
      pushToast({
        title: err instanceof Error ? err.message : t("otpError"),
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!normalizedPhone || otpCode.trim().length !== 6) {
      pushToast({ title: t("otpInvalidCode"), variant: "error" });
      return;
    }
    setBusy(true);
    try {
      const session = accessToken
        ? await linkVerifiedPhone(
            { phone: normalizedPhone, code: otpCode.trim() },
            accessToken,
          )
        : await verifyOtp({
            phone: normalizedPhone,
            code: otpCode.trim(),
            full_name: fullName.trim() || undefined,
          });
      setSession(session);
      hapticNotify("success");
      pushToast({ title: t("phoneVerifiedSuccess"), variant: "success" });
      onVerified?.(normalizedPhone);
    } catch (err) {
      hapticNotify("error");
      pushToast({
        title: err instanceof Error ? err.message : t("otpError"),
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
          {t("phoneVerifyTitle")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!accessToken ? (
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("fullNameLabel")}
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t("fullNamePlaceholder")}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            />
          </div>
        ) : null}

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">
            {t("phoneLabel")}
          </label>
          <div className="flex gap-2">
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+998901234567"
              className="min-h-[44px] flex-1 rounded-md border border-border bg-background px-3 text-sm tabular-nums"
            />
            {isTelegram ? (
              <Button variant="outline" onClick={() => void handleRequestContact()}>
                <Phone className="h-4 w-4" aria-hidden="true" />
                {t("shareTelegramContact")}
              </Button>
            ) : null}
          </div>
          {!normalizedPhone && phoneInput.length > 4 ? (
            <p className="text-xs text-destructive">{t("invalidPhone")}</p>
          ) : null}
        </div>

        <Button
          className="w-full"
          variant={otpRequested ? "outline" : "default"}
          disabled={busy || !normalizedPhone}
          onClick={() => void handleRequestOtp()}
        >
          {t("sendOtpBtn")}
        </Button>

        {deepLink ? (
          <a
            href={deepLink}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-4 text-sm font-medium text-primary"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            {t("openBotForOtp")}
          </a>
        ) : null}

        {otpRequested ? (
          <div className="space-y-2 pt-1">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              placeholder={t("otpPlaceholder")}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-center text-base font-semibold tracking-widest tabular-nums"
            />
            <Button
              className="w-full"
              disabled={busy || otpCode.trim().length !== 6}
              onClick={() => void handleVerifyOtp()}
            >
              {t("verifyOtpBtn")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
