"use client";

import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EASE } from "./motion";

type Item = { href: string; label: string };

/** Up to three links sit in the header. More get a row of their own, or a full-screen menu where they would not fit. */
export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  if (items.length === 0) return null;
  const many = items.length > 3;
  // A page below a menu item, such as one section's teachers, keeps that item marked.
  const active = items.filter(({ href }) => path === href || path.startsWith(`${href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <>
      <nav aria-label="Main" className={`order-last w-full gap-7 ${many ? "hidden xl:flex" : "flex sm:order-none sm:w-auto"}`}>
        {items.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === active ? "page" : undefined}
            className="relative inline-flex min-h-11 items-center text-[0.9375rem] text-soft transition-colors hover:text-ink aria-[current]:text-ink"
          >
            {label}
            {href === active && <m.span layoutId="nav-line" transition={{ duration: 0.6, ease: EASE }} className="absolute inset-x-0 bottom-1.5 h-px bg-ink" />}
          </Link>
        ))}
      </nav>
      {many && <Menu key={path} items={items} active={active} />}
    </>
  );
}

/** Keyed by path above, so it closes once a page has been chosen. */
function Menu({ items, active }: { items: Item[]; active: string | undefined }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // A modal dialog keeps the keyboard inside. It is removed without being closed, so the focus is given back by hand.
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  return (
    <div className="xl:hidden">
      <button ref={button} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="link min-h-11 cursor-pointer">
        Menu
      </button>
      <AnimatePresence onExitComplete={() => button.current?.focus()}>
        {open && (
          <m.dialog
            ref={dialog}
            aria-label="Menu"
            onCancel={(event) => {
              event.preventDefault();
              setOpen(false);
            }}
            initial={{ clipPath: "inset(0% 0% 100% 0%)" }}
            animate={{ clipPath: "inset(0% 0% 0% 0%)" }}
            exit={{ clipPath: "inset(0% 0% 100% 0%)", transition: { duration: 0.35, ease: "easeIn" } }}
            transition={{ duration: 0.6, ease: EASE }}
            className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto bg-white px-5 pt-3 pb-8 text-ink sm:px-10"
          >
            <div className="flex justify-end">
              <button type="button" onClick={() => setOpen(false)} className="link min-h-11 cursor-pointer">
                Close
              </button>
            </div>
            <nav aria-label="Main" className="mt-2">
              {items.map(({ href, label }, i) => (
                <m.div
                  key={href}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, ease: EASE, delay: 0.1 + i * 0.03 }}
                >
                  <Link
                    href={href}
                    aria-current={href === active ? "page" : undefined}
                    onClick={() => href === active && setOpen(false)}
                    className="flex min-h-12 items-center font-serif text-[1.75rem] leading-none aria-[current]:underline aria-[current]:decoration-1 aria-[current]:underline-offset-8"
                  >
                    {label}
                  </Link>
                </m.div>
              ))}
            </nav>
          </m.dialog>
        )}
      </AnimatePresence>
    </div>
  );
}
