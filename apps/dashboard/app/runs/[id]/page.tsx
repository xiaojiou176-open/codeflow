import { cookies } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { normalizeUiLocale, UI_LOCALE_STORAGE_KEY } from "@codeflow/frontend-shared/uiLocale";

import RunLiveLogs from "../../../components/run-view/RunLiveLogs";
import StatusTag from "../../../components/run-view/StatusTag";
import { formatTimestamp, getRunViewCopy, statusKind } from "../../../components/run-view/runViewCopy";
import { fetchDiff, fetchEvents, fetchReports, fetchRun } from "../../../lib/api";
import { safeLoad } from "../../../lib/serverPageData";
import type { EventRecord, ReportRecord } from "../../../lib/types";

type RunDetailPageParams = { id: string };

type CheckRow = { name: string; command: string; exitCode: string; passed: boolean };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

async function resolveDashboardLocale() {
  try {
    const cookieStore = await cookies();
    return normalizeUiLocale(cookieStore.get(UI_LOCALE_STORAGE_KEY)?.value);
  } catch {
    return normalizeUiLocale(undefined);
  }
}

export async function generateMetadata({ params }: { params: Promise<RunDetailPageParams> }): Promise<Metadata> {
  const { id } = await params;
  return { title: getRunViewCopy(await resolveDashboardLocale()).detailMetaTitle(id) };
}

function checkRows(reports: ReportRecord[]): CheckRow[] {
  const testReport = asRecord(reports.find((item) => item?.name === "test_report.json")?.data);
  const commands = Array.isArray(testReport.commands) ? testReport.commands : [];
  return commands.map((item) => {
    const record = asRecord(item);
    const argv = Array.isArray(record.cmd_argv) ? record.cmd_argv.map((part) => String(part)).join(" ") : asText(record.cmd);
    const exit = record.exit_code;
    return {
      name: asText(record.name) || "-",
      command: argv || "-",
      exitCode: exit === undefined || exit === null ? "-" : String(exit),
      passed: exit === 0,
    };
  });
}

function keptBranch(events: EventRecord[]): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (String(event?.event || event?.event_type) === "RESULT_BRANCH_KEPT") {
      return asText(asRecord(event.meta ?? event.context).branch);
    }
  }
  return "";
}

function diffLineClass(line: string): string {
  if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index ")) return "cf-diff-meta";
  if (line.startsWith("@@")) return "cf-diff-hunk";
  if (line.startsWith("+")) return "cf-diff-add";
  if (line.startsWith("-")) return "cf-diff-del";
  return "";
}

export default async function RunDetailPage({ params }: { params: Promise<RunDetailPageParams> }) {
  const locale = await resolveDashboardLocale();
  const copy = getRunViewCopy(locale);
  const { id } = await params;
  const { data: run, warning: runWarning } = await safeLoad(() => fetchRun(id), { run_id: id, task_id: "", status: "UNKNOWN" } as never, "summary");
  const { data: events, warning: eventsWarning } = await safeLoad(() => fetchEvents(id), [] as EventRecord[], "logs");
  const { data: diffResp, warning: diffWarning } = await safeLoad(() => fetchDiff(id), { diff: "" }, "changes");
  const { data: reports, warning: reportsWarning } = await safeLoad(() => fetchReports(id), [] as ReportRecord[], "checks");
  const failedParts = [
    runWarning ? "summary" : "",
    eventsWarning ? "logs" : "",
    diffWarning ? "changes" : "",
    reportsWarning ? "checks" : "",
  ].filter(Boolean);

  const runRecord = asRecord(run);
  const manifest = asRecord(runRecord.manifest);
  const contract = asRecord(runRecord.contract);
  const repo = asRecord(manifest.repo);
  const status = asText(runRecord.status) || asText(manifest.status) || "UNKNOWN";
  const taskId = asText(runRecord.task_id) || asText(manifest.task_id) || id;
  const request = asText(asRecord(contract.inputs).spec);
  const runner = asText(asRecord(manifest.runner).name) || asText(asRecord(contract.runtime_options).runner);
  const failureReason = asText(runRecord.failure_reason) || asText(manifest.failure_reason);
  const allowedPaths = Array.isArray(runRecord.allowed_paths) ? (runRecord.allowed_paths as unknown[]).map(String) : [];
  const eventList = Array.isArray(events) ? events : [];
  const reportList = Array.isArray(reports) ? reports : [];
  const branch = keptBranch(eventList);
  const checks = checkRows(reportList);
  const diff = String(diffResp?.diff || "");

  const summary: Array<{ label: string; value: ReactNode }> = [
    { label: copy.fields.status, value: <StatusTag status={status} copy={copy} /> },
    ...(request ? [{ label: copy.fields.request, value: request }] : []),
    ...(statusKind(status) === "failed" && failureReason ? [{ label: copy.fields.reason, value: failureReason }] : []),
    { label: copy.fields.branch, value: branch ? <code className="cf-mono">{branch}</code> : copy.branchMissing },
    { label: copy.fields.started, value: formatTimestamp(manifest.created_at || runRecord.created_at) },
    { label: copy.fields.finished, value: formatTimestamp(manifest.finished_at) },
    ...(runner ? [{ label: copy.fields.runner, value: runner }] : []),
    { label: copy.fields.baseCommit, value: <code className="cf-mono">{asText(repo.baseline_ref).slice(0, 12) || "-"}</code> },
    { label: copy.fields.allowedPaths, value: allowedPaths.length ? <code className="cf-mono">{allowedPaths.join(", ")}</code> : "-" },
    { label: copy.fields.runId, value: <code className="cf-mono">{id}</code> },
  ];

  return (
    <main className="cf-page" aria-labelledby="run-detail-page-title">
      <header className="cf-page-header">
        <nav aria-label={copy.breadcrumbLabel} className="cf-breadcrumb">
          <Link href="/runs" className="cf-link">{copy.breadcrumbRuns}</Link>
          <span aria-hidden="true">/</span>
        </nav>
        <h1 id="run-detail-page-title" data-testid="run-detail-title" className="cf-page-title">{taskId}</h1>
        <p className="cf-page-intro">
          <Link href={`/runs/${encodeURIComponent(id)}/compare`} className="cf-link">{copy.compareLink}</Link>
        </p>
      </header>

      {failedParts.length > 0 ? (
        <div className="cf-notification cf-notification--warning" role="status">
          {copy.partialWarning(failedParts.join(", "))}
        </div>
      ) : null}

      <section className="cf-section" aria-labelledby="run-summary-title">
        <h2 id="run-summary-title" className="cf-section-title">{copy.summaryTitle}</h2>
        <dl className="cf-structured-list" data-testid="run-summary">
          {summary.map((row) => (
            <div className="cf-structured-row" key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="cf-section" aria-labelledby="run-checks-title">
        <h2 id="run-checks-title" className="cf-section-title">{copy.checksTitle}</h2>
        <p className="cf-helper">{copy.checksIntro}</p>
        <div className="cf-table-container">
          <table className="cf-table">
            <thead>
              <tr>
                <th scope="col">{copy.checkColumns.name}</th>
                <th scope="col">{copy.checkColumns.command}</th>
                <th scope="col" className="cf-hide-sm">{copy.checkColumns.exit}</th>
                <th scope="col">{copy.checkColumns.result}</th>
              </tr>
            </thead>
            <tbody>
              {checks.length === 0 ? (
                <tr><td colSpan={4} className="cf-table-empty">{copy.checksEmpty}</td></tr>
              ) : (
                checks.map((check, index) => (
                  <tr key={`${check.name}-${index}`}>
                    <td>{check.name}</td>
                    <td className="cf-mono cf-detail">{check.command}</td>
                    <td className="cf-hide-sm">{check.exitCode}</td>
                    <td>
                      <span className={`cf-tag cf-tag--${check.passed ? "success" : "failed"}`}>
                        {check.passed ? copy.checkPassed : copy.checkFailed}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="cf-section" aria-labelledby="run-changes-title">
        <h2 id="run-changes-title" className="cf-section-title">{copy.changesTitle}</h2>
        {diff.trim() ? (
          <pre className="cf-code" data-testid="run-diff">
            {diff.replace(/\n$/, "").split("\n").map((line, index) => (
              <span key={index} className={diffLineClass(line)}>{line}{"\n"}</span>
            ))}
          </pre>
        ) : (
          <p className="cf-helper">{copy.changesEmpty}</p>
        )}
      </section>

      <RunLiveLogs runId={id} runStatus={status} initialEvents={eventList} locale={locale} />
    </main>
  );
}
