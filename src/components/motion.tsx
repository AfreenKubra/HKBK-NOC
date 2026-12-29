"use client";

import { AnimatePresence, domMax, LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useState, type ReactNode } from "react";

/** Starts at once and settles slowly. */
export const EASE = [0.22, 1, 0.36, 1] as const;

// False on the server and while the first page hydrates.
let started = false;

/**
 * With reducedMotion="user", nothing moves for people who ask their device for less motion.
 * The features load with the page. If they came later, a row approved before they arrived
 * would never be removed from its list.
 */
export function MotionRoot({ children }: { children: ReactNode }) {
  useEffect(() => {
    started = true;
  }, []);
  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.7, ease: EASE }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

/** Text uncovered from its top edge down. The first page shows it straight away, so nobody waits for a script to read. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const [first] = useState(() => !started);
  return (
    <m.div
      initial={first ? false : { clipPath: "inset(0% 0% 100% 0%)", y: 28 }}
      animate={{ clipPath: "inset(0% 0% 0% 0%)", y: 0, transitionEnd: { clipPath: "none" } }}
      transition={{ duration: 0.9, ease: EASE, delay }}
      className={className}
    >
      {children}
    </m.div>
  );
}

/** The work on a page, which follows its title quickly so that nobody waits for it. */
export function Follow({ children, className }: { children: ReactNode; className?: string }) {
  const [first] = useState(() => !started);
  return (
    <m.div
      initial={first ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: EASE, delay: 0.12 }}
      className={className}
    >
      {children}
    </m.div>
  );
}

/**
 * A coloured field that is drawn up from the bottom, behind its content.
 * The first page has it in place, because the white text on it cannot be read without it.
 */
export function Curtain({ className }: { className: string }) {
  const [first] = useState(() => !started);
  return (
    <m.div
      aria-hidden="true"
      initial={first ? false : { scaleY: 0 }}
      animate={{ scaleY: 1 }}
      transition={{ duration: 1.1, ease: EASE }}
      style={{ originY: 1 }}
      className={`absolute inset-0 -z-10 ${className}`}
    />
  );
}

/** An ink line drawn from the left. */
export function Line({ delay = 0, drawn = true, className = "bg-ink" }: { delay?: number; drawn?: boolean; className?: string }) {
  return (
    <m.span
      aria-hidden="true"
      initial={{ scaleX: 0 }}
      animate={{ scaleX: drawn ? 1 : 0 }}
      transition={{ duration: 1, ease: EASE, delay }}
      style={{ originX: 0 }}
      className={`block h-px ${className}`}
    />
  );
}

/**
 * A list whose rows leave to the right once they are dealt with, while the rest close the gap.
 * It takes items and not children: large children of a server component can arrive as
 * placeholders, which AnimatePresence would leave out.
 */
export function Rows({ items, className = "", rowClassName }: { items: { id: string; row: ReactNode }[]; className?: string; rowClassName?: string }) {
  return (
    <ul className={`relative ${className}`}>
      <AnimatePresence initial={false} mode="popLayout">
        {items.map(({ id, row }) => (
          <m.li
            key={id}
            layout="position"
            transition={{ duration: 0.35, ease: EASE }}
            exit={{ opacity: 0, x: 72, transition: { duration: 0.25, ease: "easeIn" } }}
            className={rowClassName}
          >
            {row}
          </m.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** The filled part of a thin bar, in percent of its parent. */
export function Bar({ percent, className }: { percent: number; className: string }) {
  return (
    <m.div
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 1.1, ease: EASE, delay: 0.1 }}
      style={{ width: `${Math.min(100, Math.max(0, percent))}%`, originX: 0 }}
      className={`h-full ${className}`}
    />
  );
}

/** A large figure that rolls over to the next one when it changes. */
export function Figure({ value }: { value: number }) {
  return (
    <span className="relative inline-block overflow-clip pb-[0.06em] font-serif text-8xl leading-none tabular-nums sm:text-9xl">
      <AnimatePresence initial={false} mode="popLayout">
        <m.span
          key={value}
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "-110%" }}
          transition={{ duration: 0.6, ease: EASE }}
          className="inline-block"
        >
          {value}
        </m.span>
      </AnimatePresence>
    </span>
  );
}
