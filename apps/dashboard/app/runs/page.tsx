import { cookies } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import { normalizeUiLocale, UI_LOCALE_STORAGE_KEY } from "@codeflow/frontend-shared/uiLocale";

import Breakable from "../../components/run-view/Breakable";
import StatusTag from "../../components/run-view/StatusTag";
import { formatTimestamp, getRunViewCopy, statusKind, type StatusKind } from "../../components/run-view/runViewCopy";
import { fetchRuns } from "../../lib/api";
import { safeLoad } from "../../lib/serverPageData";

type RunsPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const PAGE_SIZE = 50;
const FILTERS: Array<{ key: "all" | Exclude<StatusKind, "unknown">; query: string }> = [
  { key: "all", query: "" },
  { key: "failed", query: "FAILED" },
  { key: "running", query: "RUNNING" },
  { key: "success", query: "SUCCESS" },
];

async function resolveDashboardLocale() {
  try {
    const cookieStore = await cookies();
    return normalizeUiLocale(cookieStore.get(UI_LOCALE_STORAGE_KEY)?.value);
  } catch {
    return normalizeUiLocale(undefined);
  }
}

export function buildRunsMetadata(locale: "en" | "zh-CN"): Metadata {
  const copy = getRunViewCopy(locale);
  return { title: copy.runsMetaTitle, description: copy.runsMetaDescription };
}

export async function generateMetadata(): Promise<Metadata> {
  return buildRunsMetadata(await resolveDashboardLocale());
}

function queryValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? String(value[0] || "").trim() : String(value || "").trim();
}

function filterKind(query: string): StatusKind | "" {
  if (!query) return "";
  return statusKind(query);
}

function sortTime(run: { created_at?: string; start_ts?: string; last_event_ts?: string }): number {
  const raw = run.created_at || run.start_ts || run.last_event_ts || "";
  const value = Date.parse(raw);
  return Number.isNaN(value) ? 0 : value;
}

export default async function RunsPage({ searchParams }: RunsPageProps) {
  const locale = await resolveDashboardLocale();
  const copy = getRunViewCopy(locale);
  const params = searchParams ? await searchParams : {};
  const statusQuery = queryValue(params.status).toUpperCase();
  const activeKind = filterKind(statusQuery);
  const { data: runs, warning } = await safeLoad(fetchRuns, [], "Run records");
  const allRuns = (Array.isArray(runs) ? runs : []).slice().sort((a, b) => sortTime(b) - sortTime(a));
  const filtered = activeKind ? allRuns.filter((run) => statusKind(run.status) === activeKind) : allRuns;
  const visible = filtered.slice(0, PAGE_SIZE);

  return (
    <main className="cf-page" aria-labelledby="runs-page-title">
      <header className="cf-page-header">
        <h1 id="runs-page-title" className="cf-page-title">{copy.runsTitle}</h1>
        <p className="cf-page-intro">{copy.runsIntro}</p>
      </header>

      {warning ? (
        <div className="cf-notification cf-notification--error" role="status">
          {copy.loadError}
        </div>
      ) : null}

      <nav className="cf-tabs" aria-label={copy.filterLabel}>
        {FILTERS.map((filter) => {
          const selected = filter.key === "all" ? activeKind === "" : activeKind === filter.key;
          return (
            <Link
              key={filter.key}
              href={filter.query ? `/runs?status=${filter.query}` : "/runs"}
              className={`cf-tab ${selected ? "is-selected" : ""}`}
              aria-current={selected ? "page" : undefined}
            >
              {copy.filters[filter.key]}
            </Link>
          );
        })}
      </nav>

      {warning ? null : (
        <div className="cf-table-container">
          <table className="cf-table">
            <thead>
              <tr>
                <th scope="col">{copy.columns.task}</th>
                <th scope="col">{copy.columns.status}</th>
                <th scope="col" className="cf-hide-sm">{copy.columns.started}</th>
                <th scope="col" className="cf-hide-sm">{copy.columns.updated}</th>
                <th scope="col" className="cf-hide-sm">{copy.columns.note}</th>
                <th scope="col" className="cf-hide-md">{copy.columns.runId}</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="cf-table-empty">
                    {allRuns.length === 0 ? copy.emptyAll : copy.emptyFiltered}
                  </td>
                </tr>
              ) : (
                visible.map((run) => {
                  const href = `/runs/${encodeURIComponent(run.run_id)}`;
                  const failed = statusKind(run.status) === "failed";
                  return (
                    <tr key={run.run_id}>
                      <td>
                        <Link href={href} className="cf-link cf-task"><Breakable text={run.task_id || run.run_id} /></Link>
                        {/* Narrow screens hide the other columns and show this line. */}
                        <span className="cf-cell-sub">
                          {formatTimestamp(run.created_at || run.start_ts)}
                          {failed && run.failure_reason ? (
                            <>
                              <br />
                              {run.failure_reason}
                            </>
                          ) : null}
                        </span>
                      </td>
                      <td><StatusTag status={run.status} copy={copy} /></td>
                      <td className="cf-time cf-hide-sm">{formatTimestamp(run.created_at || run.start_ts)}</td>
                      <td className="cf-time cf-hide-sm">{formatTimestamp(run.last_event_ts)}</td>
                      <td className="cf-hide-sm">{failed ? run.failure_reason || "-" : "-"}</td>
                      <td className="cf-mono cf-hide-md"><span className="cf-truncate" title={run.run_id}>{run.run_id}</span></td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > visible.length ? (
        <p className="cf-helper" role="status">{copy.shown(visible.length, filtered.length)}</p>
      ) : null}
    </main>
  );
}
