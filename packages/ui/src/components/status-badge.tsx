import { cn } from "../lib/utils";

export type DomainStatus =
  | "pending"
  | "confirmed"
  | "seated"
  | "completed"
  | "cancelled"
  | "no_show"
  | "new"
  | "accepted"
  | "cooking"
  | "ready"
  | "served";

const STATUS_STYLES: Record<DomainStatus, string> = {
  pending: "border-amber-700/25 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  new: "border-amber-700/25 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  confirmed: "border-emerald-800/25 bg-emerald-600/15 text-emerald-900 dark:text-emerald-200",
  accepted: "border-emerald-800/25 bg-emerald-600/15 text-emerald-900 dark:text-emerald-200",
  cooking: "border-orange-700/25 bg-orange-500/15 text-orange-900 dark:text-orange-200",
  ready: "border-teal-800/25 bg-teal-600/15 text-teal-900 dark:text-teal-200",
  seated: "border-primary/30 bg-primary/15 text-primary",
  served: "border-primary/30 bg-primary/15 text-primary",
  completed: "border-border bg-muted text-muted-foreground",
  cancelled: "border-destructive/30 bg-destructive/15 text-destructive",
  no_show: "border-destructive/30 bg-destructive/15 text-destructive",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: DomainStatus;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        STATUS_STYLES[status],
        className,
      )}
    >
      {label ?? status}
    </span>
  );
}
