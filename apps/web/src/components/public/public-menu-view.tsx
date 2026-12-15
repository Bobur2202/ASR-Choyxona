"use client";

import {
  formatUzsFromTiyin,
  pickLocalizedText,
  type PublicCategory,
  type PublicMenuItem,
} from "@asr/shared";
import {
  Badge,
  Button,
  Chip,
  MenuItemCard,
  PriceTag,
  VariantSheet,
  type DishVariantOption,
} from "@asr/ui";
import { Phone, Printer, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { EmptyStatePanel } from "@/components/shared/state-panels";

export function PublicMenuView({
  categories,
  phones,
}: {
  categories: PublicCategory[];
  phones: readonly string[];
}) {
  const locale = useLocale();
  const t = useTranslations("tmaFlow");
  const tWeb = useTranslations("web");

  const [selectedCategoryId, setSelectedCategoryId] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [activeVariantItem, setActiveVariantItem] = useState<PublicMenuItem | null>(
    null,
  );
  const [selectedCounts, setSelectedCounts] = useState<Record<string, number>>({});

  const visibleCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .filter((c) => selectedCategoryId === "all" || c.id === selectedCategoryId)
      .map((cat) => ({
        ...cat,
        items: cat.items
          .filter((item) => item.in_stock)
          .filter((item) => {
            if (!q) return true;
            return (
              item.name_uz.toLowerCase().includes(q) ||
              (item.name_ru ?? "").toLowerCase().includes(q) ||
              (item.name_en ?? "").toLowerCase().includes(q)
            );
          }),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, search, selectedCategoryId]);

  const handleVariantSelect = (variantOpt: DishVariantOption) => {
    if (!activeVariantItem) return;
    const key = `${activeVariantItem.id}:${variantOpt.id}`;
    setSelectedCounts((prev) => ({
      ...prev,
      [key]: Number(((prev[key] ?? 0) + (activeVariantItem.unit === "kg" ? 0.5 : 1)).toFixed(1)),
    }));
    setActiveVariantItem(null);
  };

  return (
    <div className="space-y-6">
      {/* Sticky category nav + search + print button */}
      <div className="no-print sticky top-[69px] z-20 space-y-3 rounded-xl border border-border bg-card/95 p-3 shadow-sm backdrop-blur">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("menuSearchPlaceholder")}
              className="min-h-[44px] w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="shrink-0"
          >
            <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {tWeb("printMenuBtn")}
          </Button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          <Chip
            selected={selectedCategoryId === "all"}
            onClick={() => setSelectedCategoryId("all")}
          >
            {t("filterAll")}
          </Chip>
          {categories.map((cat) => {
            const catName =
              pickLocalizedText(locale, {
                uz: cat.name_uz,
                ru: cat.name_ru,
                en: cat.name_en,
              }) ?? cat.name_uz;
            return (
              <Chip
                key={cat.id}
                selected={selectedCategoryId === cat.id}
                onClick={() => setSelectedCategoryId(cat.id)}
              >
                {catName}
              </Chip>
            );
          })}
        </div>
      </div>

      {visibleCategories.length === 0 ? (
        <EmptyStatePanel
          title={t("menuEmptyTitle")}
          description={t("menuEmptyHint")}
        />
      ) : (
        <div className="space-y-8">
          {visibleCategories.map((cat) => {
            const catName =
              pickLocalizedText(locale, {
                uz: cat.name_uz,
                ru: cat.name_ru,
                en: cat.name_en,
              }) ?? cat.name_uz;

            return (
              <section key={cat.id} className="space-y-4">
                <h2 className="font-display text-2xl font-bold text-primary">
                  {catName}
                </h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {cat.items.map((item) => {
                    const itemName =
                      pickLocalizedText(locale, {
                        uz: item.name_uz,
                        ru: item.name_ru,
                        en: item.name_en,
                      }) ?? item.name_uz;

                    if (item.price_on_request) {
                      return (
                        <div
                          key={item.id}
                          className="print-avoid-break flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-sm"
                        >
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {item.requires_preorder ? (
                                <Badge variant="accent">
                                  {t("requiresPreorderBadge")}
                                </Badge>
                              ) : null}
                            </div>
                            <h3 className="font-semibold">{itemName}</h3>
                            <PriceTag
                              tiyin={null}
                              priceOnRequest
                              onRequestLabel={t("priceOnRequestText")}
                            />
                          </div>
                          {phones[0] ? (
                            <a
                              href={`tel:${phones[0]}`}
                              className="no-print inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                            >
                              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                              {t("callForPriceBtn")}
                            </a>
                          ) : null}
                        </div>
                      );
                    }

                    const hasVariants = item.variants.length > 0;
                    const minVariantPrice = hasVariants
                      ? Math.min(...item.variants.map((v) => v.price_tiyin))
                      : item.price_tiyin;

                    return (
                      <div key={item.id} className="print-avoid-break space-y-2">
                        <MenuItemCard
                          item={{
                            name: itemName,
                            unit: item.unit,
                            unitLabel: item.unit_label,
                            priceTiyin: minVariantPrice,
                            priceOnRequest: item.price_on_request,
                            requiresPreorder: item.requires_preorder,
                            isPopular: item.is_popular,
                            hasVariants,
                            imageUrl: item.image_url,
                          }}
                          preorderLabel={t("requiresPreorderBadge")}
                          variantsButtonLabel={t("chooseVariantBtn")}
                          onRequestLabel={t("priceOnRequestText")}
                          onOpenVariants={
                            hasVariants ? () => setActiveVariantItem(item) : undefined
                          }
                        />
                        {hasVariants ? (
                          <div className="flex flex-wrap gap-1.5 px-1 text-xs text-muted-foreground">
                            {item.variants.map((v) => (
                              <Badge key={v.id} variant="outline">
                                {v.label}: {formatUzsFromTiyin(v.price_tiyin)}
                                {selectedCounts[`${item.id}:${v.id}`]
                                  ? ` (${selectedCounts[`${item.id}:${v.id}`]})`
                                  : ""}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <VariantSheet
        open={Boolean(activeVariantItem)}
        onClose={() => setActiveVariantItem(null)}
        title={
          activeVariantItem
            ? (pickLocalizedText(locale, {
                uz: activeVariantItem.name_uz,
                ru: activeVariantItem.name_ru,
                en: activeVariantItem.name_en,
              }) ?? activeVariantItem.name_uz)
            : ""
        }
        variants={
          activeVariantItem?.variants.map((v) => ({
            id: v.id,
            label: v.label,
            priceTiyin: v.price_tiyin,
          })) ?? []
        }
        onSelect={handleVariantSelect}
      />
    </div>
  );
}
