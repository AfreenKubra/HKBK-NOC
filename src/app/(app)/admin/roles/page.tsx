import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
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
    <>
      <div>
        <h1>Roles</h1>
        <p className="mt-1 text-soft">
          Teachers and mentors are added when you save their emails in a section. Add the HOD, accounts and exam section here. Anyone
          not listed is a student.
        </p>
      </div>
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
      <section className="panel overflow-x-auto">
        <table className="table">
          <thead><tr><th>Email</th><th>Role</th><th>Department</th><th>Added by</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.email}>
                <td>{row.email}</td>
                <td>{ROLE_LABEL[row.role]}</td>
                <td>{row.department}</td>
                <td>{row.assigned_by}</td>
                <td>
                  <ActionForm action={removeRole} confirm={`Remove the role of ${row.email}? Requests waiting for them will stop there.`}>
                    <input type="hidden" name="email" value={row.email} />
                    <button className="link cursor-pointer">Remove</button>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
