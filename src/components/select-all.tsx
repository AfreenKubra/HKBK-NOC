"use client";

/** Ticks every checkbox that belongs to the given form. */
export function SelectAll({ formId }: { formId: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5">
      <input
        type="checkbox"
        className="size-5 cursor-pointer accent-pad"
        onChange={(event) => {
          const form = document.getElementById(formId) as HTMLFormElement;
          for (const box of form.elements) {
            if (box instanceof HTMLInputElement && box.type === "checkbox") box.checked = event.target.checked;
          }
        }}
      />
      Select all
    </label>
  );
}
