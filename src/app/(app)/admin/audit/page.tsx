import type { Metadata } from "next";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { createUserClient } from "@/lib/supabase/server";
import { STATUS_LABEL, type RequestStatus } from "@/lib/types";

export const metadata: Metadata = { title: "Audit log" };

const PAGE_SIZE = 100;

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  await requireRole("admin");
  const params = await searchParams;
  const actor = typeof params.actor === "string" ? params.actor.trim().toLowerCase() : "";
  const before = typeof params.before === "string" && /^\d+$/.test(params.before) ? params.before : null;
  const supabase = await createUserClient();
  let query = supabase.from("audit_log").select();
  if (actor) query = query.eq("actor_email", actor);
  if (before) query = query.lt("id", before);
  const rows = unwrap(await query.order("id", { ascending: false }).limit(PAGE_SIZE)) ?? [];
  const label = (status: RequestStatus | null) => (status ? STATUS_LABEL[status] : null);

  return (
    <Page title="Audit log">
      <form className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-80">
          <label htmlFor="actor" className="label">Changes made by (email)</label>
          <input id="actor" name="actor" type="email" defaultValue={actor} className="field" />
        </div>
        <button className="btn btn-quiet">Show</button>
      </form>
      <section className="sheet">
        {rows.length === 0 ? <p>No entries.</p> : (
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Status after</th><th>Detail</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td data-l="When" className="md:whitespace-nowrap">{formatDateTime(row.at)}</td>
                  <td data-l="Who">{row.actor_email}</td>
                  <td data-l="What">{row.action}{row.request_id && <span className="block text-sm text-soft">{row.request_id.slice(0, 8)}</span>}</td>
                  <td data-l="Status after">{row.from_status === row.to_status ? "" : label(row.to_status)}</td>
                  <td data-l="Detail" className="max-w-sm break-words">{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {rows.length === PAGE_SIZE && (
        <a className="link" href={`/admin/audit?${new URLSearchParams({ actor, before: String(rows.at(-1).id) })}`}>Older entries</a>
      )}
    </Page>
  );
}
