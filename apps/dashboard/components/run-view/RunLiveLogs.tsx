"use client";

import { useEffect, useState } from "react";
import { fetchAgentStatus, fetchEvents } from "../../lib/api";
import type { EventRecord } from "../../lib/types";
import { formatTimestamp, getRunViewCopy, statusKind } from "./runViewCopy";
import type { UiLocale } from "@codeflow/frontend-shared/uiCopy";

const REFRESH_MS = 3000;
const DETAIL_MAX = 160;

type AgentRow = { agent_id?: string; role?: string; stage?: string; current_files?: string[] };

function eventName(event: EventRecord): string {
  return String(event.event || event.event_type || "-");
}

function eventDetail(event: EventRecord): string {
  const source = (event.meta ?? event.context ?? event.payload) as unknown;
  if (source === undefined || source === null) return "";
  const text = typeof source === "string" ? source : JSON.stringify(source);
  if (!text || text === "{}") return "";
  return text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX)}…` : text;
}

export default function RunLiveLogs({
  runId,
  runStatus,
  initialEvents,
  locale,
}: {
  runId: string;
  runStatus: string;
  initialEvents: EventRecord[];
  locale: UiLocale;
}) {
  const copy = getRunViewCopy(locale);
  const [events, setEvents] = useState<EventRecord[]>(initialEvents);
  const [logsError, setLogsError] = useState(false);
  const [agents, setAgents] = useState<AgentRow[] | null>(null);
  const [agentError, setAgentError] = useState(false);
  const inProgress = statusKind(runStatus) === "running";

  useEffect(() => {
    let cancelled = false;
    async function loadAgents() {
      try {
        const payload = (await fetchAgentStatus(runId)) as { agents?: AgentRow[] };
        if (!cancelled) {
          setAgents(Array.isArray(payload?.agents) ? payload.agents : []);
          setAgentError(false);
        }
      } catch {
        if (!cancelled) setAgentError(true);
      }
    }
    async function loadEvents() {
      try {
        const next = await fetchEvents(runId);
        if (!cancelled && Array.isArray(next)) {
          setEvents(next);
          setLogsError(false);
        }
      } catch {
        if (!cancelled) setLogsError(true);
      }
    }
    void loadAgents();
    if (!inProgress) {
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setInterval(() => {
      void loadEvents();
      void loadAgents();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [runId, inProgress]);

  return (
    <>
      <section className="cf-section" aria-labelledby="run-agent-title">
        <h2 id="run-agent-title" className="cf-section-title">{copy.agentTitle}</h2>
        {agentError ? (
          <div className="cf-notification cf-notification--error" role="status">{copy.agentError}</div>
        ) : agents === null ? (
          <p className="cf-helper">…</p>
        ) : agents.length === 0 ? (
          <p className="cf-helper">{copy.agentNone}</p>
        ) : (
          <dl className="cf-structured-list" data-testid="run-agent-list">
            {agents.map((agent, index) => (
              <div className="cf-structured-row" key={`${agent.agent_id}-${agent.role}-${index}`}>
                <dt>{[agent.agent_id, agent.role].filter(Boolean).join(" · ") || "-"}</dt>
                <dd>
                  {copy.agentStage}: {agent.stage || "-"}
                  {Array.isArray(agent.current_files) && agent.current_files.length > 0 ? (
                    <>
                      <br />
                      {copy.agentFiles}: <span className="cf-mono">{agent.current_files.join(", ")}</span>
                    </>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="cf-section" aria-labelledby="run-logs-title">
        <h2 id="run-logs-title" className="cf-section-title">{copy.logsTitle}</h2>
        <p className="cf-helper">{copy.logsIntro}{inProgress ? ` ${copy.logsRefreshing}` : ""}</p>
        {logsError ? (
          <div className="cf-notification cf-notification--warning" role="status">{copy.logsError}</div>
        ) : null}
        <div className="cf-table-container">
          <table className="cf-table cf-table--compact">
            <thead>
              <tr>
                <th scope="col">{copy.logColumns.time}</th>
                <th scope="col" className="cf-hide-sm">{copy.logColumns.level}</th>
                <th scope="col">{copy.logColumns.event}</th>
                <th scope="col" className="cf-hide-sm">{copy.logColumns.detail}</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr><td colSpan={4} className="cf-table-empty">{copy.logsEmpty}</td></tr>
              ) : (
                events.map((event, index) => (
                  <tr key={`${event.ts}-${eventName(event)}-${index}`} className={String(event.level) === "ERROR" ? "is-error" : undefined}>
                    <td className="cf-nowrap cf-mono">{formatTimestamp(event.ts).replace(" UTC", "")}</td>
                    <td className="cf-hide-sm">{String(event.level || "-")}</td>
                    <td className="cf-mono">{eventName(event)}</td>
                    <td className="cf-mono cf-detail cf-hide-sm">{eventDetail(event)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
