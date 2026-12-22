"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ViewTransition } from "react";

export function Nav({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  if (items.length === 0) return null;
  return (
    <nav aria-label="Main" className="order-last flex w-full gap-1 sm:order-none sm:w-auto">
      {items.map(({ href, label }) => {
        const current = path === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={`relative inline-flex min-h-11 items-center px-3 font-medium first:-ml-3 sm:first:ml-0 ${current ? "" : "text-pad-pale hover:text-white"}`}
          >
            {label}
            {current && (
              <ViewTransition name="nav-mark" share="nav-mark" default="none">
                <span className="absolute inset-x-3 bottom-1 h-[3px] bg-copy" />
              </ViewTransition>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
