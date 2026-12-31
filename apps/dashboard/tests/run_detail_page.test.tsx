import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCookies, mockRefresh } = vi.hoisted(() => ({
  mockCookies: vi.fn(),
  mockRefresh: vi.fn(),
}));

vi.mock("../lib/api", () => ({
  fetchAgentStatus: vi.fn(),
  fetchDiff: vi.fn(),
  fetchEvents: vi.fn(),
  fetchReports: vi.fn(),
  fetchRun: vi.fn(),
  fetchRuns: vi.fn(),
  replayRun: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: mockCookies,
}));

vi.mock("next/navigation", () => {
  const router = { refresh: mockRefresh };
  return { useRouter: () => router };
});

import RunDetailPage, { generateMetadata } from "../app/runs/[id]/page";
import RunLiveLogs, { REFRESH_MS } from "../components/run-view/RunLiveLogs";
import {
  fetchAgentStatus,
  fetchDiff,
  fetchEvents,
  fetchReports,
  fetchRun,
  fetchRuns,
  replayRun,
} from "../lib/api";

const CHECK = { name: "hello-file-present", cmd: "git grep --untracked -q mock -- docs/demo/hello.txt", must_pass: true };

function runPayload(overrides: Record<string, unknown> = {}) {
  return {
    run_id: "run-1",
    task_id: "quickstart_mock_hello",
    status: "SUCCESS",
    allowed_paths: ["docs/demo"],
    contract: { inputs: { spec: "Create docs/demo/hello.txt" }, acceptance_tests: [CHECK] },
    manifest: {
      created_at: "2026-12-31T13:07:52.855694+00:00",
      finished_at: "2026-12-31T13:07:54.422175+00:00",
      runner: { name: "agents" },
      repo: { baseline_ref: "dfe2f89da2030187a0d0bb49b027f641511ff801" },
    },
    ...overrides,
  };
}

const PASSED_REPORT = {
  name: "test_report.json",
  data: {
    commands: [
      { name: CHECK.name, cmd_argv: ["git", "grep", "--untracked", "-q", "mock", "--", "docs/demo/hello.txt"], exit_code: 0 },
    ],
  },
};

const DIFF = "diff --git a/docs/demo/hello.txt b/docs/demo/hello.txt\n--- /dev/null\n+++ b/docs/demo/hello.txt\n@@ -0,0 +1 @@\n+mock\n";

async function renderPage(id = "run-1") {
  const view = render(await RunDetailPage({ params: Promise.resolve({ id }) }));
  await screen.findByText(/No agent information|这次运行没有 agent 信息/);
  return view;
}

function summaryRow(label: string): HTMLElement {
  const term = within(screen.getByTestId("run-summary")).getByText(label, { selector: "dt" });
  return term.parentElement as HTMLElement;
}

describe("run detail page", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockCookies.mockResolvedValue({ get: () => undefined });
    vi.mocked(fetchRun).mockResolvedValue(runPayload() as never);
    vi.mocked(fetchEvents).mockResolvedValue([
      { ts: "2026-12-31T13:07:54Z", level: "INFO", event: "RESULT_BRANCH_KEPT", meta: { branch: "codeflow-run-1" } },
    ] as never[]);
    vi.mocked(fetchDiff).mockResolvedValue({ diff: DIFF } as never);
    vi.mocked(fetchReports).mockResolvedValue([PASSED_REPORT] as never[]);
    vi.mocked(fetchAgentStatus).mockResolvedValue({ agents: [] } as never);
  });

  it("shows the task, what was asked, the kept branch, checks, changes and logs", async () => {
    await renderPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("quickstart_mock_hello");
    expect(within(summaryRow("Status")).getByText("Succeeded")).toHaveClass("cf-tag--success");
    expect(summaryRow("What the agent was asked")).toHaveTextContent("Create docs/demo/hello.txt");
    expect(summaryRow("Branch with the changes")).toHaveTextContent("codeflow-run-1");
    expect(summaryRow("Base commit")).toHaveTextContent("dfe2f89da203");
    expect(summaryRow("Runner")).toHaveTextContent("agents");
    expect(summaryRow("Paths the agent may change")).toHaveTextContent("docs/demo");
    expect(summaryRow("Started")).toHaveTextContent("2026-12-31 13:07:52 UTC");

    const checks = within(screen.getByTestId("run-checks"));
    expect(checks.getByText(CHECK.cmd)).toBeInTheDocument();
    expect(checks.getByText("Passed")).toHaveClass("cf-tag--success");

    expect(within(screen.getByTestId("run-diff")).getByText("+mock")).toHaveClass("cf-diff-add");
    expect(within(screen.getByTestId("run-logs")).getByText("RESULT_BRANCH_KEPT")).toBeInTheDocument();
    expect(screen.queryByText(/proof|command tower|operator|evidence/i)).not.toBeInTheDocument();
  });

  it("explains a failed run: the reason, the refused command and no branch", async () => {
    vi.mocked(fetchRun).mockResolvedValue(
      runPayload({
        status: "FAILURE",
        contract: { acceptance_tests: [{ name: "hello-file-present", cmd: "test -f docs/demo/hello.txt" }] },
        manifest: { failure_reason: "tests failed after retries" },
      }) as never,
    );
    vi.mocked(fetchEvents).mockResolvedValue([
      {
        level: "ERROR",
        event: "gate_failed",
        meta: { gate: { reason: "command not in allowlist", command: "test -f docs/demo/hello.txt" } },
      },
    ] as never[]);
    vi.mocked(fetchReports).mockResolvedValue([{ name: "test_report.json", data: { status: "ERROR", commands: [] } }] as never[]);

    await renderPage();

    expect(within(summaryRow("Status")).getByText("Failed")).toHaveClass("cf-tag--failed");
    expect(summaryRow("Reason")).toHaveTextContent("tests failed after retries");
    expect(summaryRow("Reason")).toHaveTextContent("command not in allowlist: test -f docs/demo/hello.txt");
    expect(summaryRow("Branch with the changes")).toHaveTextContent("No branch was recorded.");
    const checks = within(screen.getByTestId("run-checks"));
    expect(checks.getByText("test -f docs/demo/hello.txt")).toBeInTheDocument();
    expect(checks.getByText("Not run")).toHaveClass("cf-tag--unknown");
  });

  it("links to the comparison only after one was made", async () => {
    const first = await renderPage();
    expect(screen.queryByRole("link", { name: "View run comparison" })).not.toBeInTheDocument();
    expect(summaryRow("Comparison")).toHaveTextContent(
      "bash scripts/run_orchestrator_cli.sh replay run-1 \\ --baseline-run-id <other run ID>",
    );
    first.unmount();

    vi.mocked(fetchReports).mockResolvedValue([PASSED_REPORT, { name: "run_compare_report.json", data: {} }] as never[]);
    await renderPage();

    expect(screen.getByRole("link", { name: "View run comparison" })).toHaveAttribute("href", "/runs/run-1/compare");
  });

  it("lists the report files with their content", async () => {
    await renderPage();

    const reports = within(screen.getByTestId("run-reports"));
    expect(reports.getByText("test_report.json")).toBeInTheDocument();
    expect(reports.getByText(/"exit_code": 0/)).toBeInTheDocument();
  });

  it("shows no compare button without an operator role, and keeps the command", async () => {
    await renderPage();

    expect(screen.queryByRole("button", { name: "Compare" })).not.toBeInTheDocument();
    expect(summaryRow("Comparison")).toHaveTextContent("replay run-1");
    expect(fetchRuns).not.toHaveBeenCalled();
  });

  it("reports a failed list of comparison candidates", async () => {
    vi.stubEnv("CODEFLOW_DASHBOARD_OPERATOR_ROLE", "OWNER");
    vi.mocked(fetchRuns).mockRejectedValueOnce(new Error("unavailable"));
    await renderPage();
    expect(summaryRow("Comparison")).toHaveTextContent("Could not load the list of runs.");
    expect(screen.queryByRole("button", { name: "Compare" })).not.toBeInTheDocument();
  });

  it("compares with another run when the server has an operator role, then reloads", async () => {
    vi.stubEnv("CODEFLOW_DASHBOARD_OPERATOR_ROLE", "OWNER");
    vi.mocked(fetchRuns).mockResolvedValue([{ run_id: "run-1" }, { run_id: "run-0" }] as never[]);
    vi.mocked(replayRun).mockResolvedValue({} as never);
    await renderPage();

    await act(async () => {
      screen.getByRole("button", { name: "Compare" }).click();
    });

    expect(replayRun).toHaveBeenCalledWith("run-1", "run-0");
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("does not offer Compare when only the browser-side role is set, because the server would refuse it", async () => {
    vi.stubEnv("NEXT_PUBLIC_CODEFLOW_OPERATOR_ROLE", "OWNER");

    await renderPage();

    expect(screen.queryByRole("button", { name: "Compare" })).not.toBeInTheDocument();
  });

  it("points to Approvals while a running run waits for approval", async () => {
    vi.mocked(fetchRun).mockResolvedValue(runPayload({ status: "RUNNING" }) as never);
    vi.mocked(fetchEvents).mockResolvedValue([{ event: "HUMAN_APPROVAL_REQUIRED" }] as never[]);

    const first = await renderPage();
    expect(screen.getByRole("link", { name: "Go to Approvals" })).toHaveAttribute("href", "/god-mode");
    first.unmount();

    vi.mocked(fetchEvents).mockResolvedValue([
      { event: "HUMAN_APPROVAL_REQUIRED" },
      { event: "HUMAN_APPROVAL_COMPLETED" },
    ] as never[]);
    await renderPage();

    expect(screen.queryByRole("link", { name: "Go to Approvals" })).not.toBeInTheDocument();
  });

  // Each failed request must not be shown as the "nothing there" answer.
  it.each([
    ["logs", fetchEvents, "Could not load the logs.", ["No branch was recorded.", "No log entries yet."]],
    ["changes", fetchDiff, "Could not load the changes.", ["The saved patch is empty.", "No patch saved yet."]],
  ])("says the %s could not be loaded instead of reporting nothing", async (part, loader, message, falseClaims) => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(loader as typeof fetchEvents).mockRejectedValue(new Error("backend down"));

    await renderPage();

    expect(screen.getByText(`Some parts of this run could not be loaded (${part}). Reload the page to try again.`)).toBeInTheDocument();
    expect(screen.getAllByText(message).length).toBeGreaterThan(0);
    for (const claim of falseClaims) {
      expect(screen.queryByText(claim, { exact: false })).not.toBeInTheDocument();
    }
    consoleSpy.mockRestore();
  });

  it("does not call checks unrun or the run uncompared when the reports failed to load", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(fetchReports).mockRejectedValue(new Error("reports backend down"));

    await renderPage();

    expect(screen.getByText("Could not load the checks.")).toBeInTheDocument();
    expect(summaryRow("Comparison")).toHaveTextContent("Could not load the reports.");
    expect(screen.queryByTestId("run-checks")).not.toBeInTheDocument();
    for (const claim of ["No comparison report was found.", "No checks were recorded.", "Not run"]) {
      expect(screen.queryByText(claim, { exact: false })).not.toBeInTheDocument();
    }
    consoleSpy.mockRestore();
  });

  it("shows no run facts when the run itself failed to load", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(fetchRun).mockRejectedValue(new Error("run backend down"));

    await renderPage();

    expect(summaryRow("Status")).toHaveTextContent("Could not load the summary.");
    expect(within(screen.getByTestId("run-summary")).queryByText("Base commit")).not.toBeInTheDocument();
    expect(screen.queryByText("Unknown")).not.toBeInTheDocument();
    expect(screen.getByText("Could not load the checks.")).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it("says what is really empty when every request succeeds", async () => {
    vi.mocked(fetchEvents).mockResolvedValue([]);
    vi.mocked(fetchDiff).mockResolvedValue({ diff: "" } as never);
    vi.mocked(fetchReports).mockResolvedValue([]);

    await renderPage();

    expect(summaryRow("Branch with the changes")).toHaveTextContent("No branch was recorded.");
    expect(summaryRow("Comparison")).toHaveTextContent("No comparison report was found.");
    expect(screen.getByText("The saved patch is empty.")).toBeInTheDocument();
    expect(screen.getByText("No log entries yet.")).toBeInTheDocument();
    expect(within(screen.getByTestId("run-checks")).getByText("No result recorded")).toBeInTheDocument();
    expect(screen.queryByText("Not run")).not.toBeInTheDocument();
    expect(screen.queryByText(/Could not load/)).not.toBeInTheDocument();
  });

  it("does not call the patch empty while the run is still in progress", async () => {
    vi.mocked(fetchRun).mockResolvedValue(runPayload({ status: "RUNNING" }) as never);
    vi.mocked(fetchDiff).mockResolvedValue({ diff: "" } as never);

    await renderPage();

    expect(screen.getByText("No patch saved yet.")).toBeInTheDocument();
    expect(screen.queryByText("The saved patch is empty.")).not.toBeInTheDocument();
  });

  it("uses Chinese copy with the zh-CN locale cookie", async () => {
    mockCookies.mockResolvedValue({ get: () => ({ value: "zh-CN" }) });

    await renderPage();

    expect(screen.getByRole("heading", { level: 2, name: "概要" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "检查" })).toBeInTheDocument();
    expect(within(summaryRow("状态")).getByText("成功")).toHaveClass("cf-tag--success");
  });

  it("gives the page a plain title and description", async () => {
    await expect(generateMetadata({ params: Promise.resolve({ id: "run-1" }) })).resolves.toEqual({
      title: "run-1 | CodeFlow",
      description: "Status, checks, changes and logs for one run.",
    });
  });
});

describe("run logs refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.mocked(fetchAgentStatus).mockResolvedValue({
      agents: [{ agent_id: "agent-1", role: "WORKER", stage: "DONE", current_files: ["docs/demo/hello.txt"] }],
    } as never);
    vi.mocked(fetchEvents).mockResolvedValue([{ event: "STATE_TRANSITION" }] as never[]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it("updates the logs while running and reloads the page when the run finishes", async () => {
    vi.mocked(fetchRun)
      .mockResolvedValueOnce({ status: "RUNNING" } as never)
      .mockResolvedValue({ status: "SUCCESS" } as never);
    render(<RunLiveLogs runId="run-1" runStatus="RUNNING" initialEvents={[]} locale="en" />);

    await advance(REFRESH_MS);
    expect(screen.getByText("STATE_TRANSITION")).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();

    await advance(REFRESH_MS);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("reloads the page when an approval request arrives", async () => {
    vi.mocked(fetchRun).mockResolvedValue({ status: "RUNNING" } as never);
    vi.mocked(fetchEvents).mockResolvedValue([{ event: "HUMAN_APPROVAL_REQUIRED" }] as never[]);
    render(<RunLiveLogs runId="run-1" runStatus="RUNNING" initialEvents={[]} locale="en" />);

    await advance(REFRESH_MS * 2);

    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("does not poll a finished run and shows its agent", async () => {
    render(<RunLiveLogs runId="run-1" runStatus="SUCCESS" initialEvents={[]} locale="en" />);

    await advance(REFRESH_MS * 3);

    expect(fetchRun).not.toHaveBeenCalled();
    expect(fetchEvents).not.toHaveBeenCalled();
    expect(fetchAgentStatus).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("run-agent-list")).toHaveTextContent("agent-1 · WORKER");
    expect(screen.getByTestId("run-agent-list")).toHaveTextContent("docs/demo/hello.txt");
  });
});
