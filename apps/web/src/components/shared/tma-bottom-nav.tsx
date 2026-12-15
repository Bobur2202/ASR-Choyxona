"use client";

import {
  Building2,
  Home,
  ShoppingBag,
  User,
  UtensilsCrossed,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { useCart } from "@/providers/cart-provider";
import { useTelegram } from "@/providers/telegram-provider";

export function TmaBottomNav() {
  const t = useTranslations("tmaFlow");
  const pathname = usePathname();
  const { totalCount } = useCart();
  const { hapticSelection } = useTelegram();

  const items = [
    { href: "/tma", label: t("tabHome"), icon: Home, matchExact: true },
    { href: "/tma/spaces", label: t("tabSpaces"), icon: Building2 },
    { href: "/tma/menu", label: t("tabMenu"), icon: UtensilsCrossed },
    { href: "/tma/cart", label: t("tabCart"), icon: ShoppingBag, badge: totalCount },
    { href: "/tma/profile", label: t("tabProfile"), icon: User },
  ];

  return (
    <nav
      aria-label="TMA navigation"
      className="fixed right-0 bottom-0 left-0 z-40 border-t border-border bg-card/95 backdrop-blur pb-[var(--tg-safe-bottom,0px)]"
    >
      <div className="mx-auto grid max-w-md grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.matchExact
            ? pathname === item.href
            : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={hapticSelection}
              className={`relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                active ? "text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
              {item.badge && item.badge > 0 ? (
                <span className="absolute top-1 right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-foreground">
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
