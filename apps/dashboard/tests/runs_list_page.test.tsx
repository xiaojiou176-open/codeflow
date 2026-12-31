import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCookies } = vi.hoisted(() => ({
  mockCookies: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("../lib/api", () => ({
  fetchRuns: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: mockCookies,
}));

import RunsPage, { buildRunsMetadata } from "../app/runs/page";
import { fetchRuns } from "../lib/api";

const RUNS = [
  { run_id: "run-old", task_id: "task-old", status: "SUCCESS", created_at: "2026-12-30T08:00:00Z" },
  {
    run_id: "run-new",
    task_id: "task-new",
    status: "FAILURE",
    created_at: "2026-12-31T08:00:00Z",
    failure_reason: "tests failed after retries",
  },
  { run_id: "run-mid", task_id: "task-mid", status: "RUNNING", created_at: "2026-12-30T12:00:00Z" },
];

function zhCookie() {
  mockCookies.mockResolvedValue({
    get: (name: string) => (name === "codeflow.ui.locale" ? { value: "zh-CN" } : undefined),
  });
}

function bodyRows(): HTMLElement[] {
  const [, ...rows] = screen.getAllByRole("row");
  return rows;
}

describe("runs list page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookies.mockResolvedValue({ get: () => undefined });
    vi.mocked(fetchRuns).mockResolvedValue(RUNS as never[]);
  });

  it("lists runs newest first with status, start time and failure reason", async () => {
    render(await RunsPage({}));

    expect(screen.getByRole("heading", { level: 1, name: "Runs" })).toBeInTheDocument();
    expect(screen.getByText("Newest runs first.")).toBeInTheDocument();
    const rows = bodyRows();
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByRole("link", { name: "task-new" })).toHaveAttribute("href", "/runs/run-new");
    expect(within(rows[0]).getByText("Failed")).toHaveClass("cf-tag--failed");
    expect(within(rows[0]).getByText("tests failed after retries")).toBeInTheDocument();
    expect(within(rows[0]).getAllByText("2026-12-31 08:00:00 UTC").length).toBeGreaterThan(0);
    expect(within(rows[1]).getByText("Running")).toHaveClass("cf-tag--running");
    expect(within(rows[2]).getByText("Succeeded")).toHaveClass("cf-tag--success");
    expect(screen.queryByText(/proof|command tower|posture|operator/i)).not.toBeInTheDocument();
  });

  it("offers status filters and applies the selected one", async () => {
    render(await RunsPage({ searchParams: Promise.resolve({ status: ["FAILED"] }) }));

    const tabs = within(screen.getByRole("navigation", { name: "Filter by status" }));
    expect(tabs.getByRole("link", { name: "All" })).toHaveAttribute("href", "/runs");
    expect(tabs.getByRole("link", { name: "Failed" })).toHaveAttribute("href", "/runs?status=FAILED");
    expect(tabs.getByRole("link", { name: "Failed" })).toHaveAttribute("aria-current", "page");
    expect(tabs.getByRole("link", { name: "Running" })).toHaveAttribute("href", "/runs?status=RUNNING");
    expect(tabs.getByRole("link", { name: "Succeeded" })).toHaveAttribute("href", "/runs?status=SUCCESS");
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByRole("link", { name: "task-new" })).toBeInTheDocument();
  });

  it("says so when no run has the selected status", async () => {
    vi.mocked(fetchRuns).mockResolvedValue([RUNS[0]] as never[]);

    render(await RunsPage({ searchParams: Promise.resolve({ status: "RUNNING" }) }));

    expect(screen.getByText("No runs with this status.")).toBeInTheDocument();
  });

  it("explains how to start the first run when there are none", async () => {
    vi.mocked(fetchRuns).mockResolvedValue([]);

    render(await RunsPage({}));

    expect(
      screen.getByText(
        "No runs yet. Try the mock example: bash scripts/run_orchestrator_cli.sh run examples/quickstart/mock_contract.json --mock",
      ),
    ).toBeInTheDocument();
  });

  it("shows the first 50 runs and says how many there are", async () => {
    const many = Array.from({ length: 60 }, (_, index) => ({ run_id: `run-${index}`, task_id: `task-${index}`, status: "SUCCESS" }));
    vi.mocked(fetchRuns).mockResolvedValue(many as never[]);

    render(await RunsPage({}));

    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByRole("status")).toHaveTextContent("Showing 50 of 60 runs.");
  });

  it("says the API could not be reached instead of saying there are no runs", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(fetchRuns).mockRejectedValue(new Error("runs api unavailable"));

    render(await RunsPage({}));

    expect(screen.getByRole("status")).toHaveTextContent(
      "Could not load runs from the CodeFlow API. Check that it is running, then reload this page.",
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/No runs/)).not.toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it("uses Chinese copy with the zh-CN locale cookie", async () => {
    zhCookie();

    render(await RunsPage({}));

    expect(screen.getByRole("heading", { level: 1, name: "运行记录" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "失败" })).toHaveAttribute("href", "/runs?status=FAILED");
    expect(within(bodyRows()[0]).getByText("失败")).toHaveClass("cf-tag--failed");
  });

  it("exports plain page titles in both languages", () => {
    expect(buildRunsMetadata("en")).toEqual({
      title: "Runs | CodeFlow",
      description: "Runs started from task files, with their status, changes and logs.",
    });
    expect(buildRunsMetadata("zh-CN").title).toBe("运行记录 | CodeFlow");
  });
});
