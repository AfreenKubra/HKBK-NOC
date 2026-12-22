import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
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
    <Page title="Sections and rules">
      <section className="panel">
        <h2>Register a section</h2>
        <p className="mt-2 max-w-3xl text-soft">
          {reader ? (
            <>First share both sheets as Viewer with <span className="font-mono text-[0.9375rem] [overflow-wrap:anywhere] text-ink">{reader}</span>.</>
          ) : (
            "Google Sheets is not set up yet: GOOGLE_SERVICE_ACCOUNT_BASE64 is missing."
          )}{" "}
          Both are checked before they are saved, and everyone named as an approver becomes staff.
        </p>
        <ActionForm action={registerSection} className="mt-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="col-span-full sm:col-span-1">
              <Field name="department" label="Department" placeholder="AIML" />
            </div>
            <Field name="semester" label="Semester" type="number" min={1} max={8} />
            <Field name="name" label="Section" placeholder="A" />
            <div className="col-span-full">
              <Field name="sheet" label="Department attendance sheet" placeholder="https://docs.google.com/spreadsheets/d/…" />
            </div>
            <div className="col-span-full">
              <Field name="contacts" label="Contacts sheet (emails, USNs and mentors)" placeholder="https://docs.google.com/spreadsheets/d/…" />
            </div>
          </div>
          <button className="btn mt-4">Check and register</button>
        </ActionForm>
      </section>

      {sections.length > 0 && (
        <section>
          <h2>Registered sections</h2>
          <ul className="mt-3 border-t-2 border-ink">
            {sections.map((section) => (
              <li key={section.id} className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2 border-b border-rule py-4">
                <div>
                  <p className="text-lg font-semibold">{section.department} semester {section.semester}, section {section.name}</p>
                  <p className="text-sm text-soft">
                    <a className="link inline-flex min-h-11 items-center" href={`https://docs.google.com/spreadsheets/d/${section.sheet_id}`} target="_blank" rel="noreferrer">Attendance sheet</a>
                    {", "}
                    <a className="link inline-flex min-h-11 items-center" href={`https://docs.google.com/spreadsheets/d/${section.contacts_sheet_id}`} target="_blank" rel="noreferrer">contacts sheet</a>
                    {section.validated_at && `, last checked ${formatDateTime(section.validated_at)}`}
                    {section.has_electives && ", has electives"}
                  </p>
                </div>
                <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
                  <ActionForm action={recheckSection} className="max-w-lg">
                    <input type="hidden" name="id" value={section.id} />
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="w-full sm:w-72">
                        <label htmlFor={`sheet-${section.id}`} className="label">New attendance sheet, if there is one</label>
                        <input id={`sheet-${section.id}`} name="sheet" className="field" />
                      </div>
                      <button className="btn btn-quiet">Check again</button>
                    </div>
                  </ActionForm>
                  <ActionForm action={removeSection} announce confirm="Remove this section? Its students cannot apply until it is registered again. Existing requests stay.">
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
    </Page>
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
