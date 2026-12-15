"use client";

import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { Alert } from "./alert";
import { Button } from "./button";
import { Card, CardContent } from "./card";

export function EmptyState({
  title = "Ma'lumot topilmadi",
  description,
  action,
  className,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("bg-milliy-pattern", className)}>
      <CardContent className="flex flex-col items-center justify-center py-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-card text-primary shadow-sm">
          <Inbox className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="font-display text-base font-semibold text-foreground">
          {title}
        </p>
        {description ? (
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {description}
          </p>
        ) : null}
        {action ? <div className="mt-4">{action}</div> : null}
      </CardContent>
    </Card>
  );
}

export function ErrorState({
  title = "Xatolik yuz berdi",
  message = "Iltimos, qayta urinib ko'ring.",
  retryLabel = "Qayta urinish",
  onRetry,
  className,
}: {
  title?: string;
  message?: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <Alert
      variant="destructive"
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-0.5 text-xs opacity-90">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <Button variant="outline" size="default" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {retryLabel}
        </Button>
      ) : null}
    </Alert>
  );
}
