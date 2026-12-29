"use client";

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useId } from "react";

const LOBES = 12;
const POINTS = LOBES * 6;
const COPIES = 5;

/** One wavy ring as smooth curves. Turned copies of it cross each other, as in the engraving on a certificate. */
const RING = (() => {
  const points = Array.from({ length: POINTS }, (_, i) => {
    const angle = (2 * Math.PI * i) / POINTS;
    const r = 91 + 8 * Math.cos(LOBES * angle);
    return [r * Math.cos(angle), r * Math.sin(angle)];
  });
  const at = (n: number) => n.toFixed(1);
  const middle = (i: number) => {
    const [a, b] = [points[i % POINTS], points[(i + 1) % POINTS]];
    return `${at((a[0] + b[0]) / 2)} ${at((a[1] + b[1]) / 2)}`;
  };
  return `M${middle(POINTS - 1)}${points.map(([x, y], i) => `Q${at(x)} ${at(y)} ${middle(i)}`).join("")}Z`;
})();

/**
 * An engraved rosette with one band for each signature, from the outside in.
 * The bands still to come are faint. Text beside it always says the same.
 */
export function Rosette({ bands, signed, stagger = 0.18, className }: { bands: number; signed: number; stagger?: number; className?: string }) {
  const id = useId();
  const still = useReducedMotion();
  return (
    <svg viewBox="-101 -101 202 202" aria-hidden="true" fill="none" stroke="currentColor" className={className}>
      <defs>
        <g id={id}>
          {Array.from({ length: COPIES }, (_, i) => (
            <path key={i} d={RING} pathLength={1} transform={`rotate(${(i * 360) / LOBES / COPIES})`} />
          ))}
        </g>
      </defs>
      {Array.from({ length: bands }, (_, i) => {
        // The bands get narrower towards the middle and leave it open.
        const scale = 0.3 ** (i / Math.max(bands, 5));
        const line = { transform: `scale(${scale.toFixed(3)}) rotate(${i * 3})`, strokeWidth: 0.45 / scale };
        return (
          <g key={i}>
            <use href={`#${id}`} opacity={0.16} {...line} />
            <m.g
              initial={{ strokeDashoffset: 1 }}
              animate={{ strokeDashoffset: i < signed ? 0 : 1 }}
              transition={still ? { duration: 0 } : { duration: 1.6, ease: "easeInOut", delay: i * stagger }}
              strokeDasharray="1 1"
            >
              <use href={`#${id}`} {...line} />
            </m.g>
          </g>
        );
      })}
    </svg>
  );
}
