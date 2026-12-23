/** The app's mark: a rubber stamp and the line it leaves. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" fill="currentColor" className={className}>
      <path d="M16 2a6 6 0 0 0-3.6 10.8L11 18H6a3 3 0 0 0-3 3v3h26v-3a3 3 0 0 0-3-3h-5l-1.4-5.2A6 6 0 0 0 16 2ZM3 27h26v3H3z" />
    </svg>
  );
}

/** The same tool drawn large enough to stamp with. Its foot is the stamping face. */
export function Stamper({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 112 104" aria-hidden="true" className={className}>
      <path fill="#12182b" d="M56 2c-13 0-22 9-22 21 0 8 4 14 9 18 3 3 4 7 3 12l-3 13h26l-3-13c-1-5 0-9 3-12 5-4 9-10 9-18C78 11 69 2 56 2Z" />
      <path fill="#fff" opacity=".22" d="M43 14c2-4 6-6 10-6-5 3-8 8-8 14 0 3 .4 5 1 7-4-4-6-10-3-15Z" />
      <path fill="#1c3cc6" d="M14 66h84a8 8 0 0 1 8 8v18H6V74a8 8 0 0 1 8-8Z" />
      <path fill="#132a8f" d="M6 86h100v6H6z" />
      <path fill="#f3a9bc" d="M10 92h92v8a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3z" />
    </svg>
  );
}
