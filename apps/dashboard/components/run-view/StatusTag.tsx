import type { ReactElement } from "react";

import { statusKind, type RunViewCopy, type StatusKind } from "./runViewCopy";

// Each kind has its own icon shape, so the tag does not rely on color alone.
const ICONS: Record<StatusKind, ReactElement> = {
  success: <path d="M3 8.5l3.5 3.5L13 4.5" />,
  failed: <path d="M4 4l8 8M12 4l-8 8" />,
  running: <path d="M8 2a6 6 0 1 1-6 6M8 5v3l2 2" />,
  unknown: <path d="M4 8h8" />,
};

export function Tag({ kind, label, status }: { kind: StatusKind; label: string; status?: string }) {
  return (
    <span className={`cf-tag cf-tag--${kind}`} data-status={status}>
      <svg
        aria-hidden="true"
        focusable="false"
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {ICONS[kind]}
      </svg>
      {label}
    </span>
  );
}

export default function StatusTag({ status, copy }: { status: unknown; copy: RunViewCopy }) {
  const kind = statusKind(status);
  return <Tag kind={kind} label={copy.status[kind]} status={String(status || "")} />;
}
