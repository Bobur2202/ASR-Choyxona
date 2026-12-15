"use client";

import {
  formatUzsFromTiyin,
  pickLocalizedText,
  type VenueSettings,
} from "@asr/shared";
import { Badge, Button } from "@asr/ui";
import {
  ArrowUp,
  CalendarPlus,
  Instagram,
  Menu,
  Moon,
  MoonStar,
  Phone,
  Send,
  Sun,
  User,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { AnalyticsScripts } from "@/components/shared/analytics-scripts";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useTelegram } from "@/providers/telegram-provider";

export function PublicShell({
  venue,
  children,
}: {
  venue: VenueSettings | null;
  children: ReactNode;
}) {
  const locale = useLocale();
  const pathname = usePathname();
  const tWeb = useTranslations("web");
  const tPublic = useTranslations("public");
  const tNav = useTranslations("nav");
  const { theme, toggleTheme } = useTelegram();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showTopBtn, setShowTopBtn] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onScroll = () => setShowTopBtn(window.scrollY > 360);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const venueName = venue?.name || tPublic("heroTitleFallback");
  const address = pickLocalizedText(locale, {
    uz: venue?.address_uz,
    ru: venue?.address_ru,
    en: venue?.address_uz,
  });

  const navLinks = [
    { href: "/joylar", label: tWeb("navSpaces") },
    { href: "/menyu", label: tWeb("navMenu") },
    { href: "/tadbirlar", label: tWeb("navEvents") },
    { href: "/parkovka", label: tWeb("navParking") },
    { href: "/aloqa", label: tWeb("navContact") },
    ...(venue?.ramadan_mode
      ? [{ href: "/ramazon", label: tWeb("navRamadan") }]
      : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <AnalyticsScripts />

      <header className="no-print sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex min-h-[44px] items-center gap-2.5 font-display text-lg font-bold text-primary"
            >
              {venue?.logo_url ? (
                <Image
                  src={venue.logo_url}
                  alt={venueName}
                  width={36}
                  height={36}
                  className="h-9 w-9 rounded-lg object-cover"
                />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
                  ASR
                </span>
              )}
              <span>{venueName}</span>
            </Link>

            <nav
              aria-label="Primary"
              className="hidden items-center gap-4 text-sm font-medium lg:flex"
            >
              {navLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "min-h-[44px] inline-flex items-center px-1.5 transition-colors hover:text-primary",
                    pathname === item.href
                      ? "font-semibold text-primary"
                      : "text-muted-foreground",
                  )}
                >
                  {item.href === "/ramazon" ? (
                    <MoonStar className="mr-1 h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  ) : null}
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={tNav("toggleTheme")}
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
            <LanguageSwitcher />
            <Link
              href="/profil"
              aria-label={tWeb("navProfile")}
              className="hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-border text-foreground hover:bg-muted sm:inline-flex"
            >
              <User className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/bron"
              className="hidden min-h-[44px] items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-95 sm:inline-flex"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              <span>{tWeb("ctaBook")}</span>
            </Link>
            <Button
              variant="outline"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={tWeb("mobileMenuToggle")}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen ? (
          <nav
            aria-label="Mobile Navigation"
            className="border-t border-border bg-card px-4 py-3 lg:hidden"
          >
            <div className="flex flex-col gap-1">
              {navLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium",
                    pathname === item.href
                      ? "bg-primary/10 text-primary"
                      : "text-foreground hover:bg-muted",
                  )}
                >
                  {item.label}
                </Link>
              ))}
              <Link
                href="/profil"
                className="flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-foreground hover:bg-muted"
              >
                {tWeb("navProfile")}
              </Link>
              <Link
                href="/bron"
                className="mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
              >
                {tWeb("ctaBook")}
              </Link>
            </div>
          </nav>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>

      <footer className="no-print border-t border-border bg-card">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div className="space-y-2">
            <p className="font-display text-base font-bold text-primary">
              {venueName}
            </p>
            {address ? (
              <p className="text-xs text-muted-foreground">{address}</p>
            ) : null}
            {venue ? (
              <p className="text-xs text-muted-foreground">
                {tPublic("workingHoursValue", {
                  open: venue.work_start,
                  close: venue.work_end,
                })}{" "}
                ({venue.timezone})
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {tPublic("contactTitle")}
            </p>
            <div className="flex flex-col gap-1.5">
              {(venue?.phones ?? []).map((ph) => (
                <a
                  key={ph}
                  href={`tel:${ph}`}
                  className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary"
                >
                  <Phone className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {ph}
                </a>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {tWeb("socialTitle")}
            </p>
            <div className="flex flex-wrap gap-2">
              {(venue?.telegram ?? []).map((handle) => {
                const url = handle.startsWith("http")
                  ? handle
                  : `https://t.me/${handle.replace(/^@/, "")}`;
                return (
                  <a
                    key={handle}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                  >
                    <Send className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    Telegram
                  </a>
                );
              })}
              {venue?.instagram ? (
                <a
                  href={
                    venue.instagram.startsWith("http")
                      ? venue.instagram
                      : `https://instagram.com/${venue.instagram.replace(/^@/, "")}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                >
                  <Instagram className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Instagram
                </a>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {tPublic("depositTitle")}
            </p>
            <Badge variant="secondary">{tPublic("noDepositBadge")}</Badge>
            <p className="text-xs text-muted-foreground">
              {tPublic("inVenuePaymentOnly")}
            </p>
            <div className="pt-1">
              <Link
                href="/maxfiylik"
                className="text-xs text-primary underline underline-offset-2"
              >
                {tWeb("privacyLink")}
              </Link>
            </div>
          </div>
        </div>
        <div className="border-t border-border/70 py-3 text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} {venueName} · {formatUzsFromTiyin(0)?.replace("0 ", "")}
        </div>
      </footer>

      {showTopBtn ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label={tWeb("scrollTopBtn")}
          className="no-print fixed bottom-6 right-6 z-40 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg hover:opacity-90"
        >
          <ArrowUp className="h-5 w-5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
