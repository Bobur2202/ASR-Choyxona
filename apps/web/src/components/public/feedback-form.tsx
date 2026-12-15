"use client";

import { normalizeUzPhone } from "@asr/shared";
import { Button, Card, CardContent, CardHeader, CardTitle, useToast } from "@asr/ui";
import { CheckCircle2, MessageSquare } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { submitGuestFeedback } from "@/lib/api-client";

export function FeedbackForm() {
  const tWeb = useTranslations("web");
  const tFlow = useTranslations("tmaFlow");
  const { pushToast } = useToast();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+998");
  const [category, setCategory] = useState<"suggestion" | "complaint">("suggestion");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [submittedId, setSubmittedId] = useState<number | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeUzPhone(phone);
    if (!name.trim() || !normalized || message.trim().length < 5) {
      pushToast({ title: tFlow("fillRequiredFields"), variant: "error" });
      return;
    }
    setBusy(true);
    try {
      const res = await submitGuestFeedback({
        name: name.trim(),
        phone: normalized,
        category,
        message: message.trim(),
      });
      setSubmittedId(res.id);
      pushToast({ title: tWeb("feedbackSentToast"), variant: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : tFlow("submitError"),
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  if (submittedId !== null) {
    return (
      <Card>
        <CardContent className="space-y-3 py-8 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
          <h3 className="text-lg font-semibold">{tWeb("feedbackThanksTitle")}</h3>
          <p className="text-sm text-muted-foreground">#{submittedId}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <MessageSquare className="h-5 w-5 text-primary" aria-hidden="true" />
          {tWeb("feedbackFormTitle")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tFlow("fullNamePlaceholder")}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            />
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+998901234567"
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            />
          </div>
          <select
            value={category}
            onChange={(e) =>
              setCategory(e.target.value as "suggestion" | "complaint")
            }
            className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
          >
            <option value="suggestion">{tWeb("feedbackTypeSuggestion")}</option>
            <option value="complaint">{tWeb("feedbackTypeComplaint")}</option>
          </select>
          <textarea
            required
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={tWeb("feedbackMessagePlaceholder")}
            className="w-full rounded-md border border-border bg-background p-3 text-sm"
          />
          <Button type="submit" disabled={busy}>
            {tWeb("feedbackSubmitBtn")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
