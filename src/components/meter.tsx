/** Attendance against the two limits that decide a request. */
export function AttendanceMeter({ value, needed, floor }: { value: number; needed: number; floor: number }) {
  const tone = value >= needed ? "bg-pass" : value >= floor ? "bg-wait" : "bg-stop";
  return (
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-lg font-semibold">{value}%</span>
        <span className="text-sm text-soft">{value >= needed ? `${needed}% needed` : `${needed}% needed, ${floor}% with condonation`}</span>
      </p>
      <div aria-hidden="true" className="relative mt-1.5 h-2 bg-rule">
        <div className={`meter-fill h-full ${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
        {(value < needed ? [floor, needed] : [needed]).map((limit) => (
          <span key={limit} className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${limit}%` }} />
        ))}
      </div>
    </div>
  );
}
