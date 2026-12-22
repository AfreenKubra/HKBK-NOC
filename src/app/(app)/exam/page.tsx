import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { formatDateTime, toIstInput } from "@/lib/format";
import { createUserClient } from "@/lib/supabase/server";
import type { ExamWindow } from "@/lib/types";
import { changeClosing, createWindow } from "./actions";

export const metadata: Metadata = { title: "Application windows" };

function state(window: ExamWindow, now: Date): "Open" | "Upcoming" | "Closed" {
  if (now < new Date(window.opens_at)) return "Upcoming";
  return now < new Date(window.closes_at) ? "Open" : "Closed";
}

export default async function ExamPage() {
  await requireRole("exam");
  const supabase = await createUserClient();
  const windows = (unwrap(
    await supabase.from("exam_windows").select("id, name, opens_at, closes_at").order("opens_at", { ascending: false }).limit(20),
  ) ?? []) as ExamWindow[];
  const now = new Date();

  return (
    <>
      <div>
        <h1>Application windows</h1>
        <p className="mt-1 text-soft">Students can apply only while a window is open, once per window. All times are Indian time.</p>
      </div>
      <section className="panel">
        <h2>Open a window</h2>
        <ActionForm action={createWindow} className="mt-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="name" className="label">Exam cycle</label>
              <input id="name" name="name" required maxLength={100} placeholder="Jan 2027 semester exams" className="field" />
            </div>
            <div>
              <label htmlFor="opens_at" className="label">Opens</label>
              <input id="opens_at" name="opens_at" type="datetime-local" required defaultValue={toIstInput(now.toISOString())} className="field" />
            </div>
            <div>
              <label htmlFor="closes_at" className="label">Closes</label>
              <input id="closes_at" name="closes_at" type="datetime-local" required className="field" />
            </div>
          </div>
          <button className="btn mt-4">Save window</button>
        </ActionForm>
      </section>
      {windows.length > 0 && (
        <section className="panel">
          <h2>Windows</h2>
          <ul className="mt-3 border-t border-ink">
            {windows.map((window) => (
              <li key={window.id} className="flex flex-wrap items-end justify-between gap-4 border-b border-rule py-4">
                <div>
                  <p className="font-medium">
                    {window.name} <span className={state(window, now) === "Open" ? "text-pass" : "text-soft"}>({state(window, now)})</span>
                  </p>
                  <p className="text-sm text-soft">{formatDateTime(window.opens_at)} to {formatDateTime(window.closes_at)}</p>
                </div>
                <ActionForm action={changeClosing} resetOnSuccess={false}>
                  <input type="hidden" name="id" value={window.id} />
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label htmlFor={`closes-${window.id}`} className="label">Closing time</label>
                      <input id={`closes-${window.id}`} name="closes_at" type="datetime-local" defaultValue={toIstInput(window.closes_at)} className="field" />
                    </div>
                    <button className="btn btn-quiet">Change</button>
                    {state(window, now) === "Open" && <button name="close" value="now" className="btn btn-stop">Close now</button>}
                  </div>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
