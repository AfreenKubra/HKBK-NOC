"use client";

import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useState } from "react";
import { EASE } from "./motion";

const EVENT = "noc:toast";

/** Shows a message that outlives the form it came from, such as a row that has just been approved. */
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
}

export function Toaster() {
  const [shown, setShown] = useState<{ id: number; message: string } | null>(null);

  useEffect(() => {
    const show = (event: Event) => setShown((last) => ({ id: (last?.id ?? 0) + 1, message: (event as CustomEvent<string>).detail }));
    window.addEventListener(EVENT, show);
    return () => window.removeEventListener(EVENT, show);
  }, []);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), 6000);
    return () => clearTimeout(timer);
  }, [shown]);

  return (
    <div role="status" className="pointer-events-none fixed inset-x-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-50 flex justify-center">
      <AnimatePresence mode="popLayout">
        {shown && (
          <m.p
            key={shown.id}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ duration: 0.45, ease: EASE }}
            className="toast bg-ink px-7 py-4 text-white"
          >
            {shown.message}
          </m.p>
        )}
      </AnimatePresence>
    </div>
  );
}
