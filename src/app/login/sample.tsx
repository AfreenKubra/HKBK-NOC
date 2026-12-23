"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { Stamper } from "@/components/mark";

const LINES = ["Machine Learning", "Speech Processing", "Class teacher", "Mentor", "HOD"];

/** A made-up certificate that gets signed line by line. It ends on, and without motion starts as, the finished one. */
export function Sample({ qr }: { qr: ReactNode }) {
  const [run, setRun] = useState(0);
  return (
    <div>
      <div key={run} className="sample slip on-paper overflow-clip p-5 [overflow-clip-margin:12px] sm:p-8" style={{ "--row": "3.5rem" } as CSSProperties}>
        <div className="flex items-start justify-between gap-5">
          <div>
            <p className="text-sm text-soft">HKBK College of Engineering</p>
            <p className="mt-1 text-2xl leading-tight font-bold [font-stretch:112%] sm:text-3xl">No Objection Certificate</p>
            <p className="mt-2 text-soft">for issue of the examination hall ticket</p>
          </div>
          <div className="w-24 shrink-0 sm:w-32">{qr}</div>
        </div>
        <div className="relative mt-6 border-t-2 border-ink">
          <ul>
            {LINES.map((line, i) => (
              <li key={line} className="flex h-(--row) items-center justify-between gap-4 border-b border-rule font-medium">
                {line}
                <span className="stamp mr-2 border-pass text-pass" style={{ "--i": i } as CSSProperties}>
                  Approved
                </span>
              </li>
            ))}
          </ul>
          <div aria-hidden="true" className="stamper absolute -top-14 right-0 w-28">
            <Stamper />
          </div>
        </div>
      </div>
      <p className="mt-6 flex flex-wrap items-center gap-x-4 text-sm text-pad-pale">
        A sample, not a real certificate.
        <button type="button" onClick={() => setRun(run + 1)} className="link min-h-11 cursor-pointer motion-reduce:hidden">
          Play again
        </button>
      </p>
    </div>
  );
}
