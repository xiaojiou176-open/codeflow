import { statusKind, type RunViewCopy } from "./runViewCopy";

export default function StatusTag({ status, copy }: { status: unknown; copy: RunViewCopy }) {
  const kind = statusKind(status);
  return (
    <span className={`cf-tag cf-tag--${kind}`} data-status={String(status || "")}>
      {copy.status[kind]}
    </span>
  );
}
