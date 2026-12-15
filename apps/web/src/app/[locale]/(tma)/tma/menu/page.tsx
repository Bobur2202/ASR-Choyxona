"use client";

import {
  pickLocalizedText,
  type PublicMenuItem,
  type PublicMenuVariant,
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
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone, Search, ShoppingBag } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "@/components/shared/state-panels";
import { Link } from "@/i18n/navigation";
import {
  fetchPublicMenu,
  fetchVenueSettings,
  getApiBaseUrl,
} from "@/lib/api-client";
import { makeCartKey, useCart } from "@/providers/cart-provider";
import { useTelegram } from "@/providers/telegram-provider";

function TmaMenuContent() {
  const locale = useLocale();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const t = useTranslations("tmaFlow");
  const { hapticImpact } = useTelegram();
  const {
    lines,
    setItemQuantity,
    setLinkedBookingId,
    totalCount,
    totalTiyin,
  } = useCart();

  const [selectedCategoryId, setSelectedCategoryId] = useState<number | "all">(
    "all",
  );
  const [search, setSearch] = useState("");
  const [activeVariantItem, setActiveVariantItem] =
    useState<PublicMenuItem | null>(null);

  useEffect(() => {
    const bId = searchParams.get("bookingId");
    if (bId && Number(bId) > 0) {
      setLinkedBookingId(Number(bId));
    }
  }, [searchParams, setLinkedBookingId]);

  const menuQuery = useQuery({
    queryKey: ["public-menu"],
    queryFn: fetchPublicMenu,
  });

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  // Live SSE stop-list updates for guests
  useEffect(() => {
    if (typeof EventSource === "undefined") {
      return;
    }
    const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
    const source = new EventSource(`${baseUrl}/api/v1/stream/menu`);
    source.addEventListener("menu.stock_updated", () => {
      void queryClient.invalidateQueries({ queryKey: ["public-menu"] });
    });
    return () => {
      source.close();
    };
  }, [queryClient]);

  const categories = useMemo(() => menuQuery.data ?? [], [menuQuery.data]);
  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .filter((c) => selectedCategoryId === "all" || c.id === selectedCategoryId)
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((item) => {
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

  const getLineQuantity = (itemId: number, variantId: number | null = null) => {
    const found = lines.find((l) => l.key === makeCartKey(itemId, variantId));
    return found?.quantity ?? 0;
  };

  const handleVariantSelect = (variantOpt: DishVariantOption) => {
    if (!activeVariantItem) return;
    hapticImpact("light");
    const variantObj: PublicMenuVariant | undefined =
      activeVariantItem.variants.find((v) => v.id === Number(variantOpt.id));
    if (!variantObj) return;
    const itemName =
      pickLocalizedText(locale, {
        uz: activeVariantItem.name_uz,
        ru: activeVariantItem.name_ru,
        en: activeVariantItem.name_en,
      }) ?? activeVariantItem.name_uz;

    const currentQty = getLineQuantity(activeVariantItem.id, variantObj.id);
    setItemQuantity(
      {
        itemId: activeVariantItem.id,
        variantId: variantObj.id,
        name: itemName,
        variantLabel: variantObj.label,
        unit: activeVariantItem.unit,
        unitPriceTiyin: variantObj.price_tiyin,
        requiresPreorder: activeVariantItem.requires_preorder,
      },
      currentQty > 0 ? currentQty + 1 : 1,
    );
  };

  if (menuQuery.isLoading) {
    return <LoadingPanel />;
  }
  if (menuQuery.isError) {
    return (
      <ErrorStatePanel
        message={
          menuQuery.error instanceof Error ? menuQuery.error.message : undefined
        }
        onRetry={() => void menuQuery.refetch()}
      />
    );
  }

  const primaryPhone = venueQuery.data?.phones?.[0] ?? null;

  return (
    <div className="space-y-4">
      {/* Search bar */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("menuSearchPlaceholder")}
          className="min-h-[44px] w-full rounded-lg border border-border bg-card pr-3 pl-9 text-sm"
        />
      </div>

      {/* Horizontal scrollable 12 categories */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <Chip
          selected={selectedCategoryId === "all"}
          onClick={() => setSelectedCategoryId("all")}
          className="shrink-0"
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
              onClick={() => {
                hapticImpact("light");
                setSelectedCategoryId(cat.id);
              }}
              className="shrink-0"
            >
              {catName}
            </Chip>
          );
        })}
      </div>

      {filteredCategories.length === 0 ? (
        <EmptyStatePanel
          title={t("menuEmptyTitle")}
          description={t("menuEmptyHint")}
        />
      ) : (
        <div className="space-y-6">
          {filteredCategories.map((cat) => {
            const catTitle =
              pickLocalizedText(locale, {
                uz: cat.name_uz,
                ru: cat.name_ru,
                en: cat.name_en,
              }) ?? cat.name_uz;
            return (
              <section key={cat.id} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold">{catTitle}</h2>
                  <Badge variant="outline">{cat.items.length}</Badge>
                </div>

                <div className="space-y-3">
                  {cat.items.map((item) => {
                    const dishName =
                      pickLocalizedText(locale, {
                        uz: item.name_uz,
                        ru: item.name_ru,
                        en: item.name_en,
                      }) ?? item.name_uz;
                    const hasVariants = item.variants.length > 0;
                    const firstPrice = hasVariants
                      ? item.variants[0]?.price_tiyin
                      : item.price_tiyin;

                    return (
                      <div key={item.id} className="space-y-1.5">
                        <MenuItemCard
                          item={{
                            name: dishName,
                            unit: item.unit,
                            unitLabel: item.unit_label,
                            priceTiyin: firstPrice,
                            priceOnRequest: item.price_on_request,
                            requiresPreorder: item.requires_preorder,
                            isPopular: item.is_popular,
                            hasVariants,
                            imageUrl: item.image_url,
                          }}
                          preorderLabel={t("requiresPreorderBadge")}
                          variantsButtonLabel={t("chooseVariantBtn")}
                          onRequestLabel={t("priceOnRequestText")}
                          quantity={getLineQuantity(item.id, null)}
                          onQuantityChange={
                            hasVariants || item.price_on_request || item.price_tiyin === null
                              ? undefined
                              : (qty) => {
                                  hapticImpact("light");
                                  setItemQuantity(
                                    {
                                      itemId: item.id,
                                      variantId: null,
                                      name: dishName,
                                      variantLabel: null,
                                      unit: item.unit,
                                      unitPriceTiyin: item.price_tiyin!,
                                      requiresPreorder: item.requires_preorder,
                                    },
                                    qty,
                                  );
                                }
                          }
                          onOpenVariants={
                            hasVariants
                              ? () => {
                                  hapticImpact("light");
                                  setActiveVariantItem(item);
                                }
                              : undefined
                          }
                        />
                        {item.price_on_request && primaryPhone ? (
                          <a
                            href={`tel:${primaryPhone.replace(/\s+/g, "")}`}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-semibold text-primary hover:bg-muted"
                          >
                            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            {t("callForPriceBtn")}: {primaryPhone}
                          </a>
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

      {/* Floating Cart Banner */}
      {totalCount > 0 ? (
        <div className="sticky bottom-16 z-30 pt-2">
          <Link href="/tma/cart">
            <Button className="w-full justify-between shadow-lg" size="lg">
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                {t("goToCartBtn")} ({totalCount})
              </span>
              <PriceTag
                tiyin={totalTiyin}
                className="text-primary-foreground"
              />
            </Button>
          </Link>
        </div>
      ) : null}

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

export default function TmaMenuPage() {
  return (
    <Suspense fallback={<LoadingPanel />}>
      <TmaMenuContent />
    </Suspense>
  );
}
