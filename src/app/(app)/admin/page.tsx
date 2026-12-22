import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { serviceAccountEmail } from "@/lib/sheets/client";
import { createUserClient } from "@/lib/supabase/server";
import { recheckSection, registerSection, removeSection, saveSettings } from "./actions";

export const metadata: Metadata = { title: "Sections" };
export const maxDuration = 60;

export default async function AdminPage() {
  await requireRole("admin");
  const supabase = await createUserClient();
  const [sectionRows, settingsRow] = await Promise.all([
    supabase.from("sections").select().order("department").order("semester").order("name"),
    supabase.from("settings").select().single(),
  ]);
  const sections = unwrap(sectionRows) ?? [];
  const settings = unwrap(settingsRow);
  const reader = serviceAccountEmail();

  return (
    <>
      <h1>Sections and rules</h1>
      <section className="panel">
        <h2>Register a section</h2>
        <p className="mt-1 text-sm text-soft">
          {reader ? (
            <>First share both sheets as Viewer with <span className="font-mono text-ink">{reader}</span>.</>
          ) : (
            "Google Sheets is not set up yet: GOOGLE_SERVICE_ACCOUNT_BASE64 is missing."
          )}{" "}
          Both are checked before they are saved, and everyone named as an approver becomes staff.
        </p>
        <ActionForm action={registerSection} className="mt-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field name="department" label="Department" placeholder="AIML" />
            <Field name="semester" label="Semester" type="number" min={1} max={8} />
            <Field name="name" label="Section" placeholder="A" />
            <div className="sm:col-span-3">
              <Field name="sheet" label="Department attendance sheet" placeholder="https://docs.google.com/spreadsheets/d/…" />
            </div>
            <div className="sm:col-span-3">
              <Field name="contacts" label="Contacts sheet (emails, USNs and mentors)" placeholder="https://docs.google.com/spreadsheets/d/…" />
            </div>
          </div>
          <button className="btn mt-4">Check and register</button>
        </ActionForm>
      </section>

      {sections.length > 0 && (
        <section className="panel">
          <h2>Registered sections</h2>
          <ul className="mt-3 border-t border-ink">
            {sections.map((section) => (
              <li key={section.id} className="flex flex-wrap items-start justify-between gap-4 border-b border-rule py-4">
                <div>
                  <p className="font-medium">{section.department} semester {section.semester}, section {section.name}</p>
                  <p className="text-sm text-soft">
                    <a className="link" href={`https://docs.google.com/spreadsheets/d/${section.sheet_id}`} target="_blank" rel="noreferrer">Attendance sheet</a>
                    {", "}
                    <a className="link" href={`https://docs.google.com/spreadsheets/d/${section.contacts_sheet_id}`} target="_blank" rel="noreferrer">contacts sheet</a>
                    {section.validated_at && `, last checked ${formatDateTime(section.validated_at)}`}
                    {section.has_electives && ", has electives"}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-3">
                  <ActionForm action={recheckSection} className="max-w-md">
                    <input type="hidden" name="id" value={section.id} />
                    <label htmlFor={`sheet-${section.id}`} className="label">New attendance sheet, if there is one</label>
                    <input id={`sheet-${section.id}`} name="sheet" className="field" />
                    <button className="btn btn-quiet mt-3">Check again</button>
                  </ActionForm>
                  <ActionForm action={removeSection} confirm="Remove this section? Its students cannot apply until it is registered again. Existing requests stay.">
                    <input type="hidden" name="id" value={section.id} />
                    <button className="btn btn-stop">Remove</button>
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>Attendance rules</h2>
        <ActionForm action={saveSettings} resetOnSuccess={false} className="mt-4">
          <div className="grid max-w-lg gap-4 sm:grid-cols-2">
            <Field name="attendance_threshold" label="Attendance needed (%)" type="number" step="0.01" min={0} max={100} defaultValue={settings.attendance_threshold} />
            <Field name="condonation_floor" label="Lowest that can be condoned (%)" type="number" step="0.01" min={0} max={100} defaultValue={settings.condonation_floor} />
          </div>
          <button className="btn mt-4">Save rules</button>
        </ActionForm>
      </section>
    </>
  );
}

function Field({ name, label, ...input }: { name: string; label: string } & React.ComponentProps<"input">) {
  return (
    <div>
      <label htmlFor={name} className="label">{label}</label>
      <input id={name} name={name} required className="field" {...input} />
    </div>
  );
}
