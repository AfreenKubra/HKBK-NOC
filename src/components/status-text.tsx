import { STATUS_LABEL, type RequestStatus } from "@/lib/types";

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
