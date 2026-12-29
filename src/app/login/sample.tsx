"use client";

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useState } from "react";
import { EASE, Line } from "@/components/motion";
import { Rosette } from "@/components/rosette";

const SIGNERS = ["Subject teachers", "Class teacher", "Mentor", "HOD", "Hall ticket"];
const PACE_MS = 1150;

/** Shows what the app does: each signature engraves one more band of the rosette. It runs once and stays finished. */
export function Sample() {
  const still = useReducedMotion();
  const [run, setRun] = useState(0);
  const [step, setStep] = useState(0);
  const signed = still ? SIGNERS.length : step;

  useEffect(() => {
    if (signed >= SIGNERS.length) return;
    const timer = setTimeout(() => setStep(signed + 1), signed === 0 ? 600 : PACE_MS);
    return () => clearTimeout(timer);
  }, [signed]);

  return (
    <div className="flex w-full max-w-xl flex-col items-center">
      <Rosette key={run} bands={SIGNERS.length} signed={signed} stagger={0} className="w-[min(100%,48svh)] min-w-56" />
      <ol className="mt-10 w-full max-w-sm">
        {SIGNERS.map((signer, i) => (
          <li key={signer} className="relative flex justify-between py-2.5">
            <span>{signer}</span>
            <m.span
              aria-hidden="true"
              initial={false}
              animate={{ opacity: i < signed ? 1 : 0 }}
              transition={{ duration: 0.8, ease: EASE, delay: i < signed ? 0.5 : 0 }}
            >
              {i === SIGNERS.length - 1 ? "Issued" : "Signed"}
            </m.span>
            <span className="absolute inset-x-0 bottom-0 bg-white/25">
              <Line drawn={i < signed} className="bg-white" />
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => {
          setRun(run + 1);
          setStep(0);
        }}
        className="link mt-5 min-h-11 cursor-pointer text-sm motion-reduce:hidden"
      >
        Play again
      </button>
    </div>
  );
}
