import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { createUserClient } from "@/lib/supabase/server";
import { assignRole, removeRole } from "../actions";

export const metadata: Metadata = { title: "Roles" };

const ROLE_LABEL: Record<string, string> = {
  staff: "Teacher (subject, class or mentor)",
  hod: "HOD",
  accounts: "Accounts",
  exam: "Exam section",
  admin: "Admin",
};

export default async function RolesPage() {
  await requireRole("admin");
  const supabase = await createUserClient();
  const rows = unwrap(await supabase.from("staff_roles").select().order("role").order("email")) ?? [];
  return (
    <Page
      title="Roles"
      lead="Teachers named in a section sheet are added when you register it. Add the HOD, accounts and exam section here. Anyone not listed is a student."
    >
      <section className="panel">
        <ActionForm action={assignRole}>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="email" className="label">College email</label>
              <input id="email" name="email" type="email" required className="field" />
            </div>
            <div>
              <label htmlFor="role" className="label">Role</label>
              <select id="role" name="role" required className="field">
                {Object.entries(ROLE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="department" className="label">Department (needed for HOD)</label>
              <input id="department" name="department" placeholder="AIML" className="field" />
            </div>
          </div>
          <button className="btn mt-4">Save role</button>
        </ActionForm>
      </section>
      <section>
        <table className="table">
          <thead><tr><th>Email</th><th>Role</th><th>Department</th><th>Added by</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.email}>
                <td data-l="Email">{row.email}</td>
                <td data-l="Role">{ROLE_LABEL[row.role]}</td>
                <td data-l="Department">{row.department}</td>
                <td data-l="Added by">{row.assigned_by}</td>
                <td>
                  <ActionForm action={removeRole} announce confirm={`Remove the role of ${row.email}? Requests waiting for them will stop there.`}>
                    <input type="hidden" name="email" value={row.email} />
                    <button aria-label={`Remove the role of ${row.email}`} className="link -my-2.5 min-h-11 cursor-pointer">Remove</button>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Page>
  );
}
