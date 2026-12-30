"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_UI_LOCALE, getUiCopy, type UiLocale } from "@codeflow/frontend-shared/uiCopy";
import {
  normalizeUiLocale,
  readPreferredUiLocaleCookie,
  persistPreferredUiLocale,
  toggleUiLocale,
  UI_LOCALE_STORAGE_KEY,
} from "@codeflow/frontend-shared/uiLocale";
import AppNav from "./AppNav";
import { DashboardLocaleProvider } from "./DashboardLocaleContext";
import { Button } from "./ui/button";

type DashboardShellChromeProps = {
  children: ReactNode;
  initialLocale?: UiLocale;
};

export default function DashboardShellChrome({
  children,
  initialLocale = DEFAULT_UI_LOCALE,
}: DashboardShellChromeProps) {
  const router = useRouter();
  const [locale, setLocale] = useState<UiLocale>(initialLocale);

  useEffect(() => {
    const cookieLocale = readPreferredUiLocaleCookie(document.cookie);
    const hasCookie = document.cookie.includes(`${UI_LOCALE_STORAGE_KEY}=`);
    const storedLocale = window.localStorage.getItem(UI_LOCALE_STORAGE_KEY);
    const explicitLocale = storedLocale ? normalizeUiLocale(storedLocale) : hasCookie ? cookieLocale : undefined;
    const nextLocale = initialLocale !== DEFAULT_UI_LOCALE ? initialLocale : explicitLocale ?? initialLocale;

    setLocale(nextLocale);

    if (storedLocale !== nextLocale || cookieLocale !== nextLocale) {
      persistPreferredUiLocale(nextLocale);
    }

    if (nextLocale !== initialLocale) {
      router.refresh();
    }
  }, [initialLocale, router]);

  const uiCopy = useMemo(() => getUiCopy(locale), [locale]);

  return (
    <DashboardLocaleProvider locale={locale} setLocale={setLocale}>
      <a className="skip-link" href="#dashboard-content">
        {uiCopy.dashboard.skipToMainContent}
      </a>
      <div className="app-shell cf-shell">
        <header className="topbar cf-header" role="banner">
          <Link href="/" className="brand-link cf-header-name">
            CodeFlow
          </Link>
          <Button
            variant="ghost"
            className="cf-header-action"
            aria-label={uiCopy.dashboard.localeToggleAriaLabel}
            onClick={() => {
              setLocale((previous) => {
                const next = toggleUiLocale(previous);
                persistPreferredUiLocale(next);
                router.refresh();
                return next;
              });
            }}
          >
            {uiCopy.dashboard.localeToggleButtonLabel}
          </Button>
        </header>
        <aside className="sidebar cf-sidenav" aria-label={uiCopy.dashboard.navigationAriaLabel}>
          <AppNav locale={locale} compact={false} />
        </aside>
        <div className="app-main">
          <div className="content" id="dashboard-content">
            {children}
          </div>
        </div>
      </div>
    </DashboardLocaleProvider>
  );
}
