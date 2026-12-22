"use client";

/** Ticks every checkbox that belongs to the given form. */
export function SelectAll({ formId }: { formId: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4 accent-pad"
        onChange={(event) => {
          document
            .querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${formId}"]`)
            .forEach((box) => (box.checked = event.target.checked));
        }}
      />
      Select all
    </label>
  );
}
