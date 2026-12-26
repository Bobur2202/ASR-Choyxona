"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { TmaBottomNav } from "@/components/shared/tma-bottom-nav";
import { Link, usePathname } from "@/i18n/navigation";

export default function TmaLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("tma");
  const pathname = usePathname();
  const isHome = pathname === "/tma" || pathname === "/tma/";

  return (
    <div className="px-4 pt-3 pb-24">
      <header className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
        <Link href="/tma" className="min-w-0">
          <h1 className="font-display truncate text-base font-bold text-primary">
            {t("title")}
          </h1>
          <p className="truncate text-[11px] text-muted-foreground">
            {t("subtitle")}
          </p>
        </Link>
        {isHome ? <LanguageSwitcher compact /> : null}
      </header>
      {children}
      <TmaBottomNav />
    </div>
  );
}
