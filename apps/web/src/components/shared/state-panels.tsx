"use client";

import {
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  Skeleton,
} from "@asr/ui";
import { useTranslations } from "next-intl";

export function LoadingPanel() {
  return (
    <Card>
      <CardContent className="space-y-3 pt-5">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-2/3" />
        <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </CardContent>
    </Card>
  );
}

export function EmptyStatePanel({
  title,
  description,
}: {
  title?: string;
  description?: string;
}) {
  const t = useTranslations("common");

  return (
    <EmptyState
      title={title ?? t("emptyTitle")}
      description={description ?? t("emptyDescription")}
    />
  );
}

export function ErrorStatePanel({
  message,
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  const t = useTranslations("common");

  return (
    <ErrorState
      title={t("errorTitle")}
      message={message ?? t("errorFallback")}
      retryLabel={t("retry")}
      onRetry={onRetry}
    />
  );
}
