import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { departmentField, managedDepartment, requireRole } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { assignRole, importStaff, removeRole } from "../actions";

export const metadata: Metadata = { title: "Staff" };

const ROLE_LABEL: Record<string, string> = {
  staff: "Teacher (subject, class or mentor)",
  hod: "HOD",
  accounts: "Accounts",
  exam: "Exam section",
  admin: "Admin",
};

export default async function RolesPage() {
  const user = await requireRole("hod");
  const own = managedDepartment(user);
  let query = createServiceClient().from("staff_roles").select().order("role").order("email");
  if (own) query = query.eq("department", own);
  const rows = unwrap(await query) ?? [];
  return (
    <Page
      title="Staff"
      lead={
        own
          ? "Add everyone who teaches or mentors here. Then choose what each one does: class teacher and subjects under Sections, mentor under Students."
          : "Teachers, mentors, the HOD, accounts and the exam section. Anyone not listed here is treated as a student."
      }
    >
      <section className="sheet">
        <h2>Add teachers</h2>
        <ActionForm action={importStaff} className="mt-4">
          <div className="max-w-40">
            <label htmlFor="staff-department" className="label">Department</label>
            <input id="staff-department" name="department" placeholder="AIML" className="field" {...departmentField(user)} />
          </div>
          <label htmlFor="rows" className="label mt-4">Name and email, one teacher per line, or copied from a spreadsheet</label>
          <textarea id="rows" name="rows" rows={5} required spellCheck={false} placeholder="Prof. Rao, rao@hkbk.edu.in" className="field" />
          <button className="btn mt-4">Save teachers</button>
        </ActionForm>
      </section>
      {!own && <section className="sheet">
        <h2>Give someone a role</h2>
        <ActionForm action={assignRole} className="mt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="name" className="label">Name</label>
              <input id="name" name="name" className="field" />
            </div>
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
      </section>}
      <section className="sheet">
        <table className="table">
          <thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Added by</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.email}>
                <td data-l="Name">
                  {row.name && <span className="block font-medium">{row.name}</span>}
                    <span className="block">{row.email}</span>
                </td>
                <td data-l="Role">{ROLE_LABEL[row.role]}</td>
                <td data-l="Department">{row.department}</td>
                <td data-l="Added by">{row.assigned_by}</td>
                <td>
                  {(!own || row.role === "staff") && <ActionForm action={removeRole} announce confirm={`Remove the role of ${row.email}? Requests waiting for them will stop there, and their subjects and mentees will need someone else.`}>
                    <input type="hidden" name="email" value={row.email} />
                    <button aria-label={`Remove the role of ${row.email}`} className="link -my-2.5 min-h-11 cursor-pointer">Remove</button>
                  </ActionForm>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Page>
  );
}
