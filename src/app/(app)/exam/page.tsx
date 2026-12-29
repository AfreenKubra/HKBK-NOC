import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Bar } from "@/components/motion";
import { Page } from "@/components/page";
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

/** How much of the window has passed, in percent. */
function elapsed(window: ExamWindow, now: Date): number {
  const opens = Date.parse(window.opens_at);
  return (100 * (now.getTime() - opens)) / (Date.parse(window.closes_at) - opens);
}

export default async function ExamPage() {
  await requireRole("exam");
  const supabase = await createUserClient();
  const windows = (unwrap(
    await supabase.from("exam_windows").select("id, name, opens_at, closes_at").order("opens_at", { ascending: false }).limit(20),
  ) ?? []) as ExamWindow[];
  const now = new Date();
  const open = windows.find((window) => state(window, now) === "Open");

  return (
    <Page
      title="Application windows"
      lead="Students can apply only while a window is open, once per window. All times are Indian time."
      aside={
        <div className="w-full sm:w-72">
          <p className="font-serif text-2xl leading-snug">{open ? `${open.name} is open` : "No window is open"}</p>
          {open && (
            <>
              <div aria-hidden="true" className="mt-4 h-[3px] bg-rule">
                <Bar percent={elapsed(open, now)} className="bg-ink" />
              </div>
              <p className="mt-2 text-soft">Closes {formatDateTime(open.closes_at)}</p>
            </>
          )}
        </div>
      }
    >
      <section className="sheet">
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
        <section className="sheet">
          <h2>Windows</h2>
          <ul className="mt-3 border-t border-rule">
            {windows.map((window) => (
              <li key={window.id} className="flex flex-wrap items-end justify-between gap-4 border-b border-rule py-4">
                <div>
                  <p className="text-lg font-medium">
                    {window.name}{" "}
                    <span className={state(window, now) === "Open" ? "text-pass" : "font-normal text-soft"}>({state(window, now)})</span>
                  </p>
                  <p className="text-soft">{formatDateTime(window.opens_at)} to {formatDateTime(window.closes_at)}</p>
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
    </Page>
  );
}
