"use client";

import { useEffect, useState } from "react";
import { Mark } from "./mark";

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
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 flex justify-center">
      {shown && (
        <p key={shown.id} className="toast flex items-center gap-3 rounded-[10px] bg-ink px-4 py-3 font-medium text-white">
          <Mark className="size-5 shrink-0 text-copy" />
          {shown.message}
        </p>
      )}
    </div>
  );
}
