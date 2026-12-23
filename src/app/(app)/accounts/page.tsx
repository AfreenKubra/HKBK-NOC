import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { createUserClient } from "@/lib/supabase/server";
import { normalizeUsn } from "@/lib/usn";
import { markFees } from "./actions";

export const metadata: Metadata = { title: "Fees" };

export default async function AccountsPage({ searchParams }: PageProps<"/accounts">) {
  await requireRole("accounts");
  const { q } = await searchParams;
  const search = typeof q === "string" ? normalizeUsn(q).replace(/[^A-Z0-9]/g, "") : "";
  const supabase = await createUserClient();
  let query = supabase.from("fee_status").select("usn, cleared, updated_by, updated_at");
  if (search) query = query.like("usn", `%${search}%`);
  const rows = unwrap(await query.order("updated_at", { ascending: false }).limit(50)) ?? [];

  return (
    <Page
      title="Fees"
      lead="A student counts as due until you mark them cleared. A change does not affect a NOC that has already been applied for."
    >
      <section className="panel">
        <ActionForm action={markFees} className="max-w-xl">
          <label htmlFor="usns" className="label">USNs, one per line or pasted from a spreadsheet</label>
          <textarea id="usns" name="usns" rows={5} required spellCheck={false} className="field font-mono" />
          <div className="mt-4 flex flex-wrap gap-3">
            <button name="status" value="cleared" className="btn">Mark as cleared</button>
            <button name="status" value="due" className="btn btn-quiet">Mark as due</button>
          </div>
        </ActionForm>
      </section>
      <section>
        <form className="flex items-end gap-3">
          <div className="min-w-0 flex-1 sm:max-w-72">
            <label htmlFor="q" className="label">Look up a USN</label>
            <input id="q" name="q" defaultValue={search} className="field font-mono" />
          </div>
          <button className="btn btn-quiet">Look up</button>
        </form>
        {rows.length === 0 ? (
          <p className="mt-5">{search ? `No record for ${search}, so the student counts as due.` : "No student has been marked yet."}</p>
        ) : (
          <table className="table mt-5">
            <thead><tr><th>USN</th><th>Fees</th><th>Changed by</th><th>Changed</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.usn}>
                  <td data-l="USN"><span className="font-mono">{row.usn}</span></td>
                  <td data-l="Fees">
                    <span className={row.cleared ? "font-semibold text-pass" : "font-semibold text-stop"}>{row.cleared ? "Cleared" : "Due"}</span>
                  </td>
                  <td data-l="Changed by">{row.updated_by}</td>
                  <td data-l="Changed">{formatDateTime(row.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </Page>
  );
}
