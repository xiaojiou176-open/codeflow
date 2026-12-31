import { cookies } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { normalizeUiLocale, UI_LOCALE_STORAGE_KEY } from "@codeflow/frontend-shared/uiLocale";

import Breakable from "../../../components/run-view/Breakable";
import ReplayCompare from "../../../components/run-view/ReplayCompare";
import RunLiveLogs from "../../../components/run-view/RunLiveLogs";
import StatusTag, { Tag } from "../../../components/run-view/StatusTag";
import {
  asRecord,
  asText,
  checkRows,
  failedGateDetail,
  hasPendingApproval,
  keptBranch,
  type CheckRow,
} from "../../../components/run-view/runFacts";
import { formatTimestamp, getRunViewCopy, statusKind, type StatusKind } from "../../../components/run-view/runViewCopy";
import { fetchDiff, fetchEvents, fetchReports, fetchRun, fetchRuns } from "../../../lib/api";
import { resolveProxyOperatorRole } from "../../../lib/apiProxy";
import { safeLoad } from "../../../lib/serverPageData";
import type { EventRecord, ReportRecord } from "../../../lib/types";

type RunDetailPageParams = { id: string };

const CHECK_KIND: Record<CheckRow["result"], StatusKind> = { passed: "success", failed: "failed", notRun: "unknown", unrecorded: "unknown" };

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
  const copy = getRunViewCopy(await resolveDashboardLocale());
  return { title: copy.detailMetaTitle(id), description: copy.detailMetaDescription };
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
    runWarning ? copy.parts.summary : "",
    eventsWarning ? copy.parts.logs : "",
    diffWarning ? copy.parts.changes : "",
    reportsWarning ? copy.parts.checks : "",
  ].filter(Boolean);

  const runRecord = asRecord(run);
  const manifest = asRecord(runRecord.manifest);
  const contract = asRecord(runRecord.contract);
  const repo = asRecord(manifest.repo);
  const status = asText(runRecord.status) || asText(manifest.status) || "UNKNOWN";
  const kind = statusKind(status);
  const taskId = asText(runRecord.task_id) || asText(manifest.task_id) || id;
  const request = asText(asRecord(contract.inputs).spec);
  const runner = asText(asRecord(manifest.runner).name) || asText(asRecord(contract.runtime_options).runner);
  const failureReason = asText(runRecord.failure_reason) || asText(manifest.failure_reason);
  const allowedPaths = Array.isArray(runRecord.allowed_paths) ? (runRecord.allowed_paths as unknown[]).map(String) : [];
  const eventList = Array.isArray(events) ? events : [];
  const reportList = Array.isArray(reports) ? reports : [];
  const branch = keptBranch(eventList);
  const gateDetail = kind === "failed" ? failedGateDetail(eventList) : "";
  const checks = checkRows(contract, reportList);
  const compared = reportList.some((item) => item?.name === "run_compare_report.json");
  const diff = String(diffResp?.diff || "");
  // The dashboard server only forwards a replay when it has an operator role.
  const { data: allRuns, warning: runsWarning } = resolveProxyOperatorRole() && !reportsWarning
    ? await safeLoad(fetchRuns, [], "runs")
    : { data: [], warning: null };
  const otherRunIds = (Array.isArray(allRuns) ? allRuns : []).map((item) => String(item.run_id)).filter((other) => other !== id);
  // A part that failed to load says so; it never reads as "there is nothing".
  const fieldError = (part: keyof typeof copy.parts) => (
    <span className="cf-error-text">{copy.partError(copy.parts[part])}</span>
  );
  const sectionError = (part: keyof typeof copy.parts) => (
    <div className="cf-notification cf-notification--error" role="status">{copy.partError(copy.parts[part])}</div>
  );

  type SummaryRow = { label: string; value: ReactNode };
  // Fields read from the run itself are left out when the run failed to load.
  const fromRun = (rows: SummaryRow[]) => (runWarning ? [] : rows);
  const summary: SummaryRow[] = [
    { label: copy.fields.status, value: runWarning ? fieldError("summary") : <StatusTag status={status} copy={copy} /> },
    ...fromRun([
      ...(request ? [{ label: copy.fields.request, value: request }] : []),
      ...(kind === "failed" && (failureReason || gateDetail)
        ? [
            {
              label: copy.fields.reason,
              value: (
                <>
                  {failureReason}
                  {gateDetail ? <code className="cf-mono cf-block">{gateDetail}</code> : null}
                </>
              ),
            },
          ]
        : []),
    ]),
    {
      label: copy.fields.branch,
      value: eventsWarning ? fieldError("logs") : branch ? <code className="cf-mono">{branch}</code> : copy.branchMissing,
    },
    ...fromRun([
      { label: copy.fields.started, value: formatTimestamp(manifest.created_at || runRecord.created_at) },
      { label: copy.fields.finished, value: formatTimestamp(manifest.finished_at) },
      ...(runner ? [{ label: copy.fields.runner, value: runner }] : []),
      { label: copy.fields.baseCommit, value: <code className="cf-mono">{asText(repo.baseline_ref).slice(0, 12) || "-"}</code> },
      { label: copy.fields.allowedPaths, value: allowedPaths.length ? <code className="cf-mono">{allowedPaths.join(", ")}</code> : "-" },
    ]),
    {
      label: copy.fields.comparison,
      value: (
        <>
          {reportsWarning ? (
            fieldError("reports")
          ) : compared ? (
            <Link href={`/runs/${encodeURIComponent(id)}/compare`} className="cf-link">{copy.viewComparison}</Link>
          ) : (
            <>
              {copy.notCompared}
              <code className="cf-mono cf-block cf-command">{`bash scripts/run_orchestrator_cli.sh replay ${id} \\\n  --baseline-run-id <other run ID>`}</code>
            </>
          )}
          {runsWarning ? fieldError("runs") : null}
          {otherRunIds.length > 0 ? <ReplayCompare runId={id} otherRunIds={otherRunIds} locale={locale} /> : null}
        </>
      ),
    },
    { label: copy.fields.runId, value: <code className="cf-mono">{id}</code> },
  ];

  return (
    <main className="cf-page" aria-labelledby="run-detail-page-title">
      <header className="cf-page-header">
        <nav aria-label={copy.breadcrumbLabel} className="cf-breadcrumb">
          <Link href="/runs" className="cf-link">{copy.breadcrumbRuns}</Link>
          <span aria-hidden="true">/</span>
        </nav>
        <h1 id="run-detail-page-title" data-testid="run-detail-title" className="cf-page-title">
          <Breakable text={taskId} />
        </h1>
      </header>

      {failedParts.length > 0 ? (
        <div className="cf-notification cf-notification--warning" role="status">
          {copy.partialWarning(failedParts.join(", "))}
        </div>
      ) : null}

      {kind === "running" && hasPendingApproval(eventList) ? (
        <div className="cf-notification cf-notification--info" role="status">
          {copy.approvalNeeded} <Link href="/god-mode" className="cf-link">{copy.openApprovals}</Link>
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
        {runWarning || reportsWarning ? (
          sectionError("checks")
        ) : (
          <div className="cf-table-container">
            <table className="cf-table" data-testid="run-checks">
              <thead>
                <tr>
                  <th scope="col" className="cf-hide-sm">{copy.checkColumns.name}</th>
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
                      <td className="cf-hide-sm">{check.name}</td>
                      <td className="cf-mono cf-detail">{check.command}</td>
                      <td className="cf-hide-sm">{check.exitCode}</td>
                      <td><Tag kind={CHECK_KIND[check.result]} label={copy.checkResult[check.result]} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="cf-section" aria-labelledby="run-changes-title">
        <h2 id="run-changes-title" className="cf-section-title">{copy.changesTitle}</h2>
        {diffWarning ? (
          sectionError("changes")
        ) : diff.trim() ? (
          <pre className="cf-code" data-testid="run-diff">
            {diff.replace(/\n$/, "").split("\n").map((line, index) => (
              <span key={index} className={diffLineClass(line)}>{line}{"\n"}</span>
            ))}
          </pre>
        ) : (
          <p className="cf-helper">{kind === "running" ? copy.changesPending : copy.changesEmpty}</p>
        )}
      </section>

      <RunLiveLogs
        runId={id}
        runStatus={status}
        initialEvents={eventList}
        initialLoadFailed={Boolean(eventsWarning)}
        locale={locale}
      />

      {reportsWarning ? (
        <section className="cf-section" aria-labelledby="run-reports-title">
          <h2 id="run-reports-title" className="cf-section-title">{copy.reportsTitle}</h2>
          {sectionError("reports")}
        </section>
      ) : reportList.length > 0 ? (
        <section className="cf-section" aria-labelledby="run-reports-title">
          <h2 id="run-reports-title" className="cf-section-title">{copy.reportsTitle}</h2>
          <p className="cf-helper">{copy.reportsIntro}</p>
          <div data-testid="run-reports">
            {reportList.map((report) => (
              <details key={report.name} className="cf-details">
                <summary className="cf-mono">{report.name}</summary>
                <pre className="cf-code">{JSON.stringify(report.data, null, 2)}</pre>
              </details>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
