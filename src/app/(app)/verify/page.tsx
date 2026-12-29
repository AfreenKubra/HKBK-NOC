import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Curtain } from "@/components/motion";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { isValidSignature } from "@/lib/signature";
import { createUserClient } from "@/lib/supabase/server";
import type { NocRequest } from "@/lib/types";
import { issueHallTicket } from "./actions";

export const metadata: Metadata = { title: "Verify NOC" };

type Found = NocRequest & { noc_number: string; exam_windows: { name: string } };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A QR link carries id and sig; the search box carries only the printed number. */
async function find(params: Record<string, string | string[] | undefined>): Promise<Found | "invalid" | null> {
  const { id, sig, number } = params;
  const supabase = await createUserClient();
  const query = supabase
    .from("noc_requests")
    .select("*, exam_windows(name)")
    .in("status", ["approved", "hall_ticket_issued"]);
  if (typeof id === "string" && typeof sig === "string") {
    if (!UUID.test(id)) return "invalid";
    const found = unwrap(await query.eq("id", id).maybeSingle()) as Found | null;
    return found && isValidSignature(found.id, found.noc_number, sig) ? found : "invalid";
  }
  if (typeof number === "string" && number.trim()) {
    return (unwrap(await query.eq("noc_number", number.trim().toUpperCase()).maybeSingle()) as Found | null) ?? "invalid";
  }
  return null;
}

export default async function VerifyPage({ searchParams }: PageProps<"/verify">) {
  await requireRole("exam");
  const params = await searchParams;
  const result = await find(params);
  return (
    <Page title="Verify a NOC" lead="Scan the QR code with a phone camera, or type the number printed on the NOC.">
      {result === "invalid" && (
        <section role="alert" className="on-colour relative isolate p-6 text-white sm:p-12">
          <Curtain className="bg-stop" />
          <h2 className="text-4xl sm:text-6xl">Do not accept this NOC</h2>
          <p className="mt-3 text-lg">It does not match any approved NOC in the system.</p>
        </section>
      )}
      {result && result !== "invalid" && <Result request={result} />}
      <form className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-72">
          <label htmlFor="number" className="label">NOC number</label>
          <input
            id="number"
            name="number"
            required
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="NOC-2026-00001"
            className="field"
          />
        </div>
        <button className="btn">Look up</button>
      </form>
    </Page>
  );
}

function Result({ request }: { request: Found }) {
  const issued = request.status === "hall_ticket_issued";
  const facts: [string, string][] = [
    ["NOC number", request.noc_number],
    ["Student", request.student_name],
    ["USN", request.usn],
    ["Section", `${request.department} ${request.semester}${request.section_name}`],
    ["Examination", request.exam_windows.name],
    ["Approved", formatDateTime(request.issued_at!)],
  ];
  return (
    <section key={request.status} className="on-colour relative isolate p-6 text-white sm:p-12">
      <Curtain className={issued ? "bg-wait" : "bg-bottle"} />
      <h2 className="text-4xl sm:text-6xl">{issued ? "Hall ticket already issued" : "Valid NOC"}</h2>
      <p className="mt-6 text-lg">
        {issued
          ? `Issued ${formatDateTime(request.hall_ticket_issued_at!)} by ${request.hall_ticket_issued_by}. Do not issue another.`
          : "Check these details against the student's ID card, not against the printout."}
      </p>
      <dl className="mt-6 grid gap-x-8 gap-y-5 border-t border-white/40 pt-6 sm:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm">{label}</dt>
            <dd className="text-lg leading-snug font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {!issued && (
        <ActionForm action={issueHallTicket} announce className="mt-8">
          <input type="hidden" name="request" value={request.id} />
          <button className="btn btn-paper min-h-14 px-8 text-base">Hall ticket issued</button>
        </ActionForm>
      )}
    </section>
  );
}
