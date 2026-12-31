"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactElement } from "react";
import { DEFAULT_UI_LOCALE, type UiLocale } from "@codeflow/frontend-shared/uiCopy";

type NavItem = {
  href: string;
  label: string;
  icon: string;
};

type NavSection = {
  title: string;
  items: NavItem[];
};

// Dashboard-only nav copy in plain words (see GLOSSARY.md). Kept here rather
// than in the shared uiCopy package so the desktop app is not affected.
const NAV_COPY = {
  en: {
    ariaLabel: "Dashboard navigation",
    primary: "Main",
    advanced: "More tools",
    labels: {
      overview: "Home",
      pm: "Plan a task",
      planner: "Plans",
      commandTower: "Sessions",
      workflows: "Workflows",
      runs: "Runs",
      approvals: "Approvals",
      agents: "Agents",
      contracts: "Task files",
      search: "Search",
      events: "All logs",
      reviews: "Reviews",
      diffGate: "Path checks",
      tests: "Tests",
      policies: "Policies",
      locks: "Locks",
      worktrees: "Worktrees",
    },
  },
  "zh-CN": {
    ariaLabel: "控制台导航",
    primary: "常用",
    advanced: "更多工具",
    labels: {
      overview: "首页",
      pm: "规划任务",
      planner: "计划",
      commandTower: "会话",
      workflows: "工作流",
      runs: "运行记录",
      approvals: "审批",
      agents: "Agents",
      contracts: "Task files",
      search: "搜索",
      events: "全部 logs",
      reviews: "评审",
      diffGate: "路径检查",
      tests: "测试",
      policies: "策略",
      locks: "锁",
      worktrees: "Worktrees",
    },
  },
} as const;

export function navCopy(locale: UiLocale) {
  return locale === "zh-CN" ? NAV_COPY["zh-CN"] : NAV_COPY.en;
}

function buildNavSections(locale: UiLocale): NavSection[] {
  const copy = navCopy(locale);
  const labels = copy.labels;
  return [
    {
      title: copy.primary,
      items: [
        { href: "/", label: labels.overview, icon: "grid" },
        { href: "/runs", label: labels.runs, icon: "play" },
        { href: "/contracts", label: labels.contracts, icon: "file" },
        { href: "/pm", label: labels.pm, icon: "message" },
        { href: "/planner", label: labels.planner, icon: "map" },
        { href: "/command-tower", label: labels.commandTower, icon: "tower" },
        { href: "/workflows", label: labels.workflows, icon: "workflow" },
        { href: "/god-mode", label: labels.approvals, icon: "zap" },
        { href: "/agents", label: labels.agents, icon: "bot" },
      ],
    },
    {
      title: copy.advanced,
      items: [
        { href: "/search", label: labels.search, icon: "search" },
        { href: "/events", label: labels.events, icon: "activity" },
        { href: "/reviews", label: labels.reviews, icon: "check" },
        { href: "/diff-gate", label: labels.diffGate, icon: "shield" },
        { href: "/tests", label: labels.tests, icon: "test" },
        { href: "/policies", label: labels.policies, icon: "lock" },
        { href: "/locks", label: labels.locks, icon: "key" },
        { href: "/worktrees", label: labels.worktrees, icon: "tree" },
      ],
    },
  ];
}

const ICON_MAP: Record<string, ReactElement> = {
  grid: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="5" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
      <rect x="9" y="9" width="5" height="5" rx="1" />
    </svg>
  ),
  message: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3h10a1 1 0 011 1v6a1 1 0 01-1 1H6l-3 3V4a1 1 0 011-1z" />
    </svg>
  ),
  tower: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2v12M4 6h8M5 2h6M3 14h10" />
    </svg>
  ),
  play: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6" />
      <path d="M6.5 5.5l4 2.5-4 2.5z" fill="currentColor" />
    </svg>
  ),
  workflow: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="4" cy="4" r="2" />
      <circle cx="12" cy="8" r="2" />
      <circle cx="4" cy="12" r="2" />
      <path d="M6 4h4l2 4M6 12h4l2-4" />
    </svg>
  ),
  map: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 3.5l3-1.5 5 2 3-1.5v10l-3 1.5-5-2-3 1.5z" />
      <path d="M5.5 2v10M10.5 4v10" />
    </svg>
  ),
  activity: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 8h3l1.5-4 3 8L11 8h3" />
    </svg>
  ),
  search: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </svg>
  ),
  shield: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2l5 2v4c0 3-2.5 5-5 6-2.5-1-5-3-5-6V4l5-2z" />
    </svg>
  ),
  file: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 2h5l4 4v8a1 1 0 01-1 1H4a1 1 0 01-1-1V3a1 1 0 011-1z" />
      <path d="M9 2v4h4" />
    </svg>
  ),
  check: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6" />
      <path d="M5.5 8l2 2 3.5-3.5" />
    </svg>
  ),
  test: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2v4l-3 7h10l-3-7V2M5 2h6" />
    </svg>
  ),
  lock: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="7" width="10" height="7" rx="1" />
      <path d="M5 7V5a3 3 0 016 0v2" />
    </svg>
  ),
  bot: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="10" height="9" rx="2" />
      <circle cx="6" cy="8" r="1" fill="currentColor" />
      <circle cx="10" cy="8" r="1" fill="currentColor" />
      <path d="M8 1v3" />
    </svg>
  ),
  key: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="5.5" cy="10.5" r="3" />
      <path d="M8 8l5-5M11 3l2 2" />
    </svg>
  ),
  tree: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 14V8h0M8 14V2M12 14V6" />
      <circle cx="4" cy="8" r="1.5" />
      <circle cx="8" cy="2" r="1.5" />
      <circle cx="12" cy="6" r="1.5" />
    </svg>
  ),
  zap: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 1L3 9h5l-1 6 6-8H8l1-6z" />
    </svg>
  ),
};

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

type AppNavProps = {
  locale?: UiLocale;
  compact?: boolean;
};

export default function AppNav({ locale = DEFAULT_UI_LOCALE, compact = false }: AppNavProps) {
  const pathname = usePathname() || "/";
  const copy = navCopy(locale);
  const navSections = buildNavSections(locale);
  const visibleSections = compact ? navSections.filter((section) => section.title === copy.primary) : navSections;

  const renderItems = (items: NavItem[]) => (
    <ul className="sidebar-list">
      {items.map((item) => {
        const isCurrent = isActive(pathname, item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={isCurrent ? "page" : undefined}
              className={`sidebar-link ${isCurrent ? "is-active" : ""}`}
              title={compact ? item.label : undefined}
            >
              {ICON_MAP[item.icon] || null}
              <span className="sidebar-link-label">{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav className="sidebar-nav" aria-label={copy.ariaLabel}>
      {visibleSections.map((section) => (
        <section key={section.title} className="sidebar-section">
          {section.title === copy.advanced ? (
            <details className="sidebar-section-details" open={section.items.some((item) => isActive(pathname, item.href))}>
              <summary className="sidebar-section-summary">
                <span className="sidebar-section-title">{section.title}</span>
              </summary>
              {renderItems(section.items)}
            </details>
          ) : (
            <>
              <h2 className="sidebar-section-title">{section.title}</h2>
              {renderItems(section.items)}
            </>
          )}
        </section>
      ))}
    </nav>
  );
}
