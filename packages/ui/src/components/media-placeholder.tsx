import { ImageIcon } from "lucide-react";
import { cn } from "../lib/utils";

export interface MediaPlaceholderProps {
  title?: string;
  hint?: string;
  aspect?: "video" | "square" | "wide";
  className?: string;
}

export function MediaPlaceholder({
  title = "ASR Choyxonasi",
  hint,
  aspect = "wide",
  className,
}: MediaPlaceholderProps) {
  const aspectClass =
    aspect === "square"
      ? "aspect-square"
      : aspect === "video"
        ? "aspect-video"
        : "min-h-[160px]";

  return (
    <div
      className={cn(
        "bg-milliy-pattern relative flex flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-muted/70 px-4 py-6 text-center",
        aspectClass,
        className,
      )}
    >
      <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-primary shadow-sm">
        <ImageIcon className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="font-display text-sm font-semibold text-foreground">
        {title}
      </p>
      {hint ? (
        <p className="mt-1 max-w-[240px] text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
