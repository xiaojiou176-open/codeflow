import type { UiLocale } from "@codeflow/frontend-shared/uiCopy";

// Copy for the run list and run detail pages. Plain words, per GLOSSARY.md:
// "task file" for the contract a person writes, "logs" for the record of a run.
const EN = {
  runsTitle: "Runs",
  runsIntro: "Newest runs first.",
  runsMetaTitle: "Runs | CodeFlow",
  runsMetaDescription: "Runs started from task files, with their status, changes and logs.",
  filterLabel: "Filter by status",
  filters: { all: "All", failed: "Failed", running: "Running", success: "Succeeded" },
  columns: { task: "Task", status: "Status", started: "Started", updated: "Last update", note: "Reason", runId: "Run ID" },
  emptyAll: "No runs yet. Try the mock example: bash scripts/run_orchestrator_cli.sh run examples/quickstart/mock_contract.json --mock",
  emptyFiltered: "No runs with this status.",
  loadError: "Could not load runs from the CodeFlow API. Check that it is running, then reload this page.",
  shown: (shown: number, total: number) => `Showing ${shown} of ${total} runs.`,
  status: { success: "Succeeded", failed: "Failed", running: "Running", unknown: "Unknown" },
  detailMetaTitle: (id: string) => `${id} | CodeFlow`,
  detailMetaDescription: "Status, checks, changes and logs for one run.",
  breadcrumbRuns: "Runs",
  breadcrumbLabel: "Breadcrumb",
  summaryTitle: "Summary",
  fields: {
    request: "What the agent was asked",
    status: "Status",
    reason: "Reason",
    runner: "Runner",
    started: "Started",
    finished: "Finished",
    baseCommit: "Base commit",
    branch: "Branch with the changes",
    allowedPaths: "Paths the agent may change",
    comparison: "Comparison",
    runId: "Run ID",
  },
  branchMissing: "No branch was recorded.",
  viewComparison: "View run comparison",
  notCompared: "No comparison report was found. To compare it with another run:",
  compareWith: "Compare with",
  compare: "Compare",
  comparing: "Comparing…",
  compareError: "The comparison did not run. Check the API log.",
  reportsTitle: "Reports",
  reportsIntro: "The JSON files this run wrote.",
  approvalNeeded: "This run is waiting for your approval.",
  openApprovals: "Go to Approvals",
  checksTitle: "Checks",
  checksIntro: "Test commands from the task file.",
  checkColumns: { name: "Name", command: "Command", exit: "Exit code", result: "Result" },
  checksEmpty: "No checks were recorded.",
  checkResult: { passed: "Passed", failed: "Failed", notRun: "Not run", unrecorded: "No result recorded" },
  changesTitle: "Changes",
  changesEmpty: "The saved patch is empty.",
  changesPending: "No patch saved yet.",
  logsTitle: "Logs",
  logsIntro: "What happened during the run, oldest first.",
  logColumns: { time: "Time", level: "Level", event: "Event", detail: "Detail" },
  logsEmpty: "No log entries yet.",
  logsRefreshing: "Updating every few seconds while the run is in progress.",
  logsError: "Could not refresh the logs. The entries below may be out of date.",
  agentTitle: "Agent",
  agentStage: "Stage",
  agentFiles: "Files",
  agentNone: "No agent information for this run.",
  agentError: "Could not load agent information.",
  loading: "Loading…",
  partialWarning: (what: string) => `Some parts of this run could not be loaded (${what}). Reload the page to try again.`,
  partError: (what: string) => `Could not load the ${what}.`,
  parts: { summary: "summary", logs: "logs", changes: "changes", checks: "checks", reports: "reports", runs: "list of runs" },
};

export type RunViewCopy = typeof EN;

const ZH: RunViewCopy = {
  runsTitle: "运行记录",
  runsIntro: "最新的在前。",
  runsMetaTitle: "运行记录 | CodeFlow",
  runsMetaDescription: "按 task file 启动的运行，含状态、改动和 logs。",
  filterLabel: "按状态筛选",
  filters: { all: "全部", failed: "失败", running: "运行中", success: "成功" },
  columns: { task: "任务", status: "状态", started: "开始时间", updated: "最后更新", note: "原因", runId: "Run ID" },
  emptyAll: "还没有运行。用 mock 示例试一次：bash scripts/run_orchestrator_cli.sh run examples/quickstart/mock_contract.json --mock",
  emptyFiltered: "没有这个状态的运行。",
  loadError: "无法从 CodeFlow API 读取运行记录。请确认 API 正在运行，然后刷新本页。",
  shown: (shown: number, total: number) => `显示 ${total} 条中的 ${shown} 条。`,
  status: { success: "成功", failed: "失败", running: "运行中", unknown: "未知" },
  detailMetaTitle: (id: string) => `${id} | CodeFlow`,
  detailMetaDescription: "一次运行的状态、检查、改动和 logs。",
  breadcrumbRuns: "运行记录",
  breadcrumbLabel: "页面路径",
  summaryTitle: "概要",
  fields: {
    request: "交给 agent 的要求",
    status: "状态",
    reason: "原因",
    runner: "Runner",
    started: "开始时间",
    finished: "结束时间",
    baseCommit: "基准 commit",
    branch: "含改动的 branch",
    allowedPaths: "agent 可以改的路径",
    comparison: "对比",
    runId: "Run ID",
  },
  branchMissing: "没有记录到 branch。",
  viewComparison: "查看对比结果",
  notCompared: "没有找到对比报告。要和另一次运行对比：",
  compareWith: "对比对象",
  compare: "对比",
  comparing: "对比中…",
  compareError: "对比没有跑成。请看 API 的日志。",
  reportsTitle: "报告",
  reportsIntro: "这次运行写出的 JSON 文件。",
  approvalNeeded: "这次运行在等你审批。",
  openApprovals: "去审批页",
  checksTitle: "检查",
  checksIntro: "task file 里的测试命令。",
  checkColumns: { name: "名称", command: "命令", exit: "退出码", result: "结果" },
  checksEmpty: "没有记录到检查项。",
  checkResult: { passed: "通过", failed: "未通过", notRun: "没有运行", unrecorded: "没有结果记录" },
  changesTitle: "改动",
  changesEmpty: "保存的 patch 是空的。",
  changesPending: "还没有保存 patch。",
  logsTitle: "Logs",
  logsIntro: "运行过程中发生的事，按时间先后排列。",
  logColumns: { time: "时间", level: "级别", event: "事件", detail: "详情" },
  logsEmpty: "还没有 log。",
  logsRefreshing: "运行进行中，每隔几秒自动更新。",
  logsError: "刷新 logs 失败，下面的内容可能不是最新的。",
  agentTitle: "Agent",
  agentStage: "阶段",
  agentFiles: "文件",
  agentNone: "这次运行没有 agent 信息。",
  agentError: "无法读取 agent 信息。",
  loading: "读取中…",
  partialWarning: (what: string) => `这次运行有部分内容没读到（${what}）。请刷新页面重试。`,
  partError: (what: string) => `没有读到${what}。`,
  parts: { summary: "概要", logs: "logs", changes: "改动", checks: "检查", reports: "报告", runs: "运行列表" },
};

export function getRunViewCopy(locale: UiLocale): RunViewCopy {
  return locale === "zh-CN" ? ZH : EN;
}

export type StatusKind = "success" | "failed" | "running" | "unknown";

export function statusKind(status: unknown): StatusKind {
  const value = String(status || "").trim().toUpperCase();
  if (!value || value === "UNKNOWN") return "unknown";
  if (["SUCCESS", "DONE", "PASSED", "PASS"].includes(value)) return "success";
  if (value.includes("FAIL") || ["REJECTED", "BLOCKED", "ERROR", "CANCELLED"].includes(value)) return "failed";
  return "running";
}

export function formatTimestamp(value: unknown): string {
  const raw = String(value || "").trim();
  if (!raw) return "-";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}
