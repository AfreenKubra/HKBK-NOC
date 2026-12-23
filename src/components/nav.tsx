"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ViewTransition } from "react";

type Item = { href: string; label: string };

/** Up to three links sit in the header. More get a row of their own, folded into a menu where they would not fit. */
export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  if (items.length === 0) return null;
  const many = items.length > 3;
  // A page below a menu item, such as one section's teachers, keeps that item marked.
  const active = items
    .filter(({ href }) => path === href || path.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <>
      <nav
        aria-label="Main"
        className={`order-last w-full gap-1 ${many ? "hidden xl:flex" : "flex sm:order-none sm:w-auto"}`}
      >
        {items.map(({ href, label }) => {
          const current = href === active;
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={`relative inline-flex min-h-11 items-center px-3 font-medium first:-ml-3 ${many ? "" : "sm:first:ml-0"} ${current ? "" : "text-pad-pale hover:text-white"}`}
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
      {many && <Menu key={path} items={items} active={active} />}
    </>
  );
}

/** Keyed by path above, so it closes once a page has been chosen. */
function Menu({ items, active }: { items: Item[]; active: string | undefined }) {
  return (
    <details className="group order-last w-full xl:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between border-y border-white/30 font-medium">
        {items.find(({ href }) => href === active)?.label ?? "Menu"}
        <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none">
          <path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </summary>
      <nav aria-label="Main" className="grid grid-cols-2 gap-x-4 border-b border-white/30 py-2 sm:grid-cols-3">
        {items.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === active ? "page" : undefined}
            className="inline-flex min-h-11 items-center font-medium text-pad-pale hover:text-white aria-[current]:text-white aria-[current]:underline aria-[current]:decoration-copy aria-[current]:decoration-[3px] aria-[current]:underline-offset-8"
          >
            {label}
          </Link>
        ))}
      </nav>
    </details>
  );
}
