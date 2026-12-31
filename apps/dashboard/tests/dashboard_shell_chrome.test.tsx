import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UI_LOCALE_STORAGE_KEY } from "@codeflow/frontend-shared/uiLocale";

const { mockRefresh, mockPathname } = vi.hoisted(() => ({
  mockRefresh: vi.fn(),
  mockPathname: vi.fn(() => "/"),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
  usePathname: () => mockPathname(),
}));

vi.mock("../components/AppNav", () => ({
  default: ({ locale, compact }: { locale: "en" | "zh-CN"; compact?: boolean }) => (
    <nav
      aria-label={locale === "zh-CN" ? "控制台导航" : "Dashboard navigation"}
      data-compact={compact ? "true" : "false"}
      data-testid="app-nav"
    >
      {locale === "zh-CN" ? "控制台导航" : "Dashboard navigation"}
    </nav>
  ),
}));

import DashboardShellChrome from "../components/DashboardShellChrome";

function clearLocaleCookie() {
  document.cookie = `${UI_LOCALE_STORAGE_KEY}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

describe("DashboardShellChrome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname.mockReturnValue("/");
    clearLocaleCookie();
    window.localStorage.clear();
  });

  it.each(["/", "/runs"])("shows the CodeFlow header and the full navigation on %s", (pathname) => {
    mockPathname.mockReturnValue(pathname);

    render(
      <DashboardShellChrome>
        <div>content</div>
      </DashboardShellChrome>,
    );

    expect(screen.getByRole("link", { name: "CodeFlow" })).toHaveAttribute("href", "/");
    expect(screen.getByTestId("app-nav")).toHaveAttribute("data-compact", "false");
    expect(screen.getByRole("button", { name: "Switch to Chinese" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Skip to dashboard content" })).toHaveAttribute("href", "#dashboard-content");
    expect(screen.queryByText(/command tower|operator shell|live read-back|page contract/i)).not.toBeInTheDocument();
  });

  it("adopts stored zh-CN locale from browser state and refreshes once", async () => {
    mockPathname.mockReturnValue("/command-tower");
    window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, "zh-CN");

    render(
      <DashboardShellChrome>
        <div>content</div>
      </DashboardShellChrome>,
    );

    await waitFor(() => expect(screen.getByTestId("app-nav")).toHaveTextContent("控制台导航"));
    expect(screen.getByRole("button", { name: "切换到英文" })).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("keeps explicit server locale when it already differs from the default", async () => {
    mockPathname.mockReturnValue("/command-tower");
    window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, "en");

    render(
      <DashboardShellChrome initialLocale="zh-CN">
        <div>content</div>
      </DashboardShellChrome>,
    );

    await waitFor(() => expect(screen.getByTestId("app-nav")).toHaveTextContent("控制台导航"));
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(UI_LOCALE_STORAGE_KEY)).toBe("zh-CN");
  });

  it("toggles locale and persists the new preference", async () => {
    mockPathname.mockReturnValue("/command-tower");

    render(
      <DashboardShellChrome>
        <div>content</div>
      </DashboardShellChrome>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch to Chinese" }));

    await waitFor(() => expect(screen.getByTestId("app-nav")).toHaveTextContent("控制台导航"));
    expect(window.localStorage.getItem(UI_LOCALE_STORAGE_KEY)).toBe("zh-CN");
    expect(mockRefresh).toHaveBeenCalled();
  });
});
