"use client";

/** Ticks every checkbox that belongs to the given form. */
export function SelectAll({ formId }: { formId: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4 accent-pad"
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
