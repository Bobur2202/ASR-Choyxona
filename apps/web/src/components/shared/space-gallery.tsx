"use client";

import { MediaPlaceholder } from "@asr/ui";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";

export interface SpaceGalleryMediaItem {
  id?: number | string;
  url: string;
}

export function SpaceGallery({
  media,
  altPrefix,
  placeholderTitle,
  placeholderHint,
  singleHeightClass = "h-56",
  gridClassName = "grid gap-3 sm:grid-cols-2",
}: {
  media: SpaceGalleryMediaItem[];
  altPrefix: string;
  placeholderTitle?: string;
  placeholderHint?: string;
  singleHeightClass?: string;
  gridClassName?: string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const close = useCallback(() => setActiveIndex(null), []);
  const showPrev = useCallback(() => {
    setActiveIndex((prev) =>
      prev === null ? null : (prev - 1 + media.length) % media.length,
    );
  }, [media.length]);
  const showNext = useCallback(() => {
    setActiveIndex((prev) =>
      prev === null ? null : (prev + 1) % media.length,
    );
  }, [media.length]);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft" && media.length > 1) showPrev();
      else if (e.key === "ArrowRight" && media.length > 1) showNext();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, close, media.length, showNext, showPrev]);

  if (media.length === 0) {
    return (
      <MediaPlaceholder
        title={placeholderTitle}
        hint={placeholderHint}
        className={singleHeightClass}
      />
    );
  }

  const activeItem = activeIndex !== null ? (media[activeIndex] ?? null) : null;

  return (
    <>
      <div className={media.length === 1 ? "" : gridClassName}>
        {media.map((item, idx) => (
          <button
            key={item.id ?? `${item.url}-${idx}`}
            type="button"
            onClick={() => setActiveIndex(idx)}
            aria-label={`${altPrefix} #${idx + 1}`}
            className={`group relative ${singleHeightClass} w-full overflow-hidden rounded-lg border border-border bg-muted text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
          >
            <Image
              src={item.url}
              alt={`${altPrefix} #${idx + 1}`}
              fill
              priority={idx === 0}
              sizes="(max-width: 768px) 100vw, 50vw"
              className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
            <span className="pointer-events-none absolute bottom-2 right-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      {activeItem !== null && activeIndex !== null ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${altPrefix} #${activeIndex + 1}`}
          onClick={close}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-3 sm:p-6"
        >
          <button
            type="button"
            onClick={close}
            aria-label="Yopish"
            className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-6 w-6" aria-hidden="true" />
          </button>

          {media.length > 1 ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                showPrev();
              }}
              aria-label="Oldingi rasm"
              className="absolute left-3 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronLeft className="h-6 w-6" aria-hidden="true" />
            </button>
          ) : null}

          <div
            onClick={(e) => e.stopPropagation()}
            className="relative h-[82vh] w-full max-w-5xl"
          >
            <Image
              src={activeItem.url}
              alt={`${altPrefix} #${activeIndex + 1}`}
              fill
              unoptimized
              sizes="100vw"
              className="object-contain"
            />
          </div>

          {media.length > 1 ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  showNext();
                }}
                aria-label="Keyingi rasm"
                className="absolute right-3 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronRight className="h-6 w-6" aria-hidden="true" />
              </button>
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white">
                {activeIndex + 1} / {media.length}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
