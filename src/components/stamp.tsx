import type { CSSProperties } from "react";
import { formatDate } from "@/lib/format";
import { STATUS_LABEL, type Approval, type RequestStatus } from "@/lib/types";

const STAMPS = {
  approved: { label: "Approved", tone: "border-pass text-pass" },
  rejected: { label: "Rejected", tone: "border-stop text-stop" },
  hold: { label: "On hold", tone: "border-wait text-wait" },
} as const;

/** index sets the order in which stamps land when a page opens. */
export function Stamp({
  approval,
  current = false,
  index = 0,
}: {
  approval: Pick<Approval, "decision" | "decided_at">;
  current?: boolean;
  index?: number;
}) {
  if (approval.decision === "pending") {
    return current ? (
      <span className="text-sm font-semibold text-pad">With them now</span>
    ) : (
      <span className="text-sm text-soft">Not signed yet</span>
    );
  }
  const { label, tone } = STAMPS[approval.decision];
  return (
    <span className={`stamp ${tone}`} style={{ "--i": index } as CSSProperties}>
      {label} {approval.decided_at && formatDate(approval.decided_at)}
    </span>
  );
}

export function StatusText({ status }: { status: RequestStatus }) {
  const tone =
    status === "approved" || status === "hall_ticket_issued"
      ? "text-pass"
      : status === "rejected"
        ? "text-stop"
        : status === "on_hold" || status === "ineligible"
          ? "text-wait"
          : "text-ink";
  return <span className={`font-semibold ${tone}`}>{STATUS_LABEL[status]}</span>;
}
