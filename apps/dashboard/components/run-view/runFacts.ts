// Facts the run detail page reads out of the run's task file, reports and logs.
import type { EventRecord, ReportRecord } from "../../lib/types";

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

export function eventName(event: EventRecord): string {
  return String(event?.event || event?.event_type || "-");
}

function eventMeta(event: EventRecord): Record<string, unknown> {
  return asRecord(event.meta ?? event.context);
}

export function keptBranch(events: EventRecord[]): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (eventName(events[index]) === "RESULT_BRANCH_KEPT") {
      return asText(eventMeta(events[index]).branch);
    }
  }
  return "";
}

export function hasPendingApproval(events: EventRecord[]): boolean {
  let pending = false;
  for (const event of events) {
    const name = eventName(event);
    if (name === "HUMAN_APPROVAL_REQUIRED") pending = true;
    if (name === "HUMAN_APPROVAL_COMPLETED" || name === "HUMAN_APPROVAL_TIMEOUT") pending = false;
  }
  return pending;
}

/** Why the last failed gate refused the run, e.g. "command not in allowlist: test -f a.txt". */
export function failedGateDetail(events: EventRecord[]): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (eventName(events[index]) === "gate_failed") {
      const gate = asRecord(eventMeta(events[index]).gate);
      return [asText(gate.reason), asText(gate.command)].filter(Boolean).join(": ");
    }
  }
  return "";
}

export type CheckRow = { name: string; command: string; exitCode: string; result: "passed" | "failed" | "notRun" | "unrecorded" };

function commandText(record: Record<string, unknown>): string {
  return Array.isArray(record.cmd_argv) ? record.cmd_argv.map((part) => String(part)).join(" ") : asText(record.cmd);
}

/**
 * One row per check in the task file, with its result. A check that never ran
 * (for example a command that is not allowed) is listed as "notRun".
 */
export function checkRows(contract: Record<string, unknown>, reports: ReportRecord[]): CheckRow[] {
  const testReport = asRecord(reports.find((item) => item?.name === "test_report.json")?.data);
  const results = (Array.isArray(testReport.commands) ? testReport.commands : []).map((item): CheckRow => {
    const record = asRecord(item);
    const exit = record.exit_code;
    return {
      name: asText(record.name) || "-",
      command: commandText(record) || "-",
      exitCode: exit === undefined || exit === null ? "-" : String(exit),
      result: exit == null ? "unrecorded" : exit === 0 ? "passed" : "failed",
    };
  });
  const unused = [...results];
  const declared = (Array.isArray(contract.acceptance_tests) ? contract.acceptance_tests : []).map((item): CheckRow => {
    const record = asRecord(item);
    const name = asText(record.name) || "-";
    const command = commandText(record) || "-";
    const index = unused.findIndex((row) => row.name === name || row.command === command);
    if (index >= 0) return unused.splice(index, 1)[0];
    return { name, command, exitCode: "-", result: Array.isArray(testReport.commands) ? "notRun" : "unrecorded" };
  });
  return [...declared, ...unused];
}
