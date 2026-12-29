"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const QUIET_MS = 30_000;

/** Loads the latest status when someone comes back to this tab, so a new signature shows without a reload. */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const check = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < QUIET_MS) return;
      last = Date.now();
      router.refresh();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [router]);
  return null;
}
