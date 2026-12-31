"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { UiLocale } from "@codeflow/frontend-shared/uiCopy";
import { replayRun } from "../../lib/api";
import { getRunViewCopy } from "./runViewCopy";

/** Compare this run with an earlier one. The page reloads with the report once it is written. */
export default function ReplayCompare({ runId, otherRunIds, locale }: { runId: string; otherRunIds: string[]; locale: UiLocale }) {
  const copy = getRunViewCopy(locale);
  const router = useRouter();
  const [baseline, setBaseline] = useState(otherRunIds[0] ?? "");
  const [state, setState] = useState<"idle" | "running" | "failed">("idle");

  async function compare() {
    setState("running");
    try {
      await replayRun(runId, baseline);
      setState("idle");
      router.refresh();
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="cf-replay">
      <label>
        {copy.compareWith}
        <select className="cf-select cf-mono" value={baseline} onChange={(event) => setBaseline(event.target.value)}>
          {otherRunIds.map((other) => (
            <option key={other} value={other}>{other}</option>
          ))}
        </select>
      </label>
      <button type="button" className="cf-button" onClick={() => void compare()} disabled={state === "running"}>
        {state === "running" ? copy.comparing : copy.compare}
      </button>
      {state === "failed" ? (
        <div className="cf-notification cf-notification--error" role="alert">{copy.compareError}</div>
      ) : null}
    </div>
  );
}
