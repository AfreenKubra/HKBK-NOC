import { Bar } from "./motion";

/** Attendance against the two limits that decide a request. */
export function AttendanceMeter({ value, needed, floor }: { value: number; needed: number; floor: number }) {
  const tone = value >= needed ? "bg-pass" : value >= floor ? "bg-wait" : "bg-stop";
  return (
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-serif text-2xl tabular-nums">{value}%</span>
        <span className="text-sm text-soft">{value >= needed ? `${needed}% needed` : `${needed}% needed, ${floor}% with condonation`}</span>
      </p>
      <div aria-hidden="true" className="relative mt-2 h-[3px] bg-rule">
        <Bar percent={value} className={tone} />
        {(value < needed ? [floor, needed] : [needed]).map((limit) => (
          <span key={limit} className="absolute -top-1 -bottom-1 w-px bg-ink" style={{ left: `${limit}%` }} />
        ))}
      </div>
    </div>
  );
}
