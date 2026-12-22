"use client";

import { startTransition, useActionState, useEffect, useRef, type ComponentProps, type FormEvent } from "react";
import type { ActionState } from "@/lib/action";

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

/**
 * A form bound to a server action. It shows the outcome under the fields, blocks a
 * second submit while one is running, and keeps what was typed if the action fails.
 */
export function ActionForm({
  action,
  children,
  confirm,
  resetOnSuccess = true,
  ...props
}: Omit<ComponentProps<"form">, "action" | "onSubmit"> & { action: Action; confirm?: string; resetOnSuccess?: boolean }) {
  const [state, dispatch, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok && resetOnSuccess) form.current?.reset();
  }, [state, resetOnSuccess]);

  // React clears a form after its action runs, even a failed one, so submit by hand.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => dispatch(data));
  }

  return (
    <form {...props} ref={form} action={dispatch} onSubmit={submit}>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      <FormMessage state={pending ? null : state} />
      {pending && (
        <p role="status" className="mt-3 text-sm text-soft">
          Working…
        </p>
      )}
    </form>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <div role={state.ok ? "status" : "alert"} className={`mt-3 text-sm ${state.ok ? "text-pass" : "text-stop"}`}>
      <p className="font-medium">{state.message}</p>
      {state.details && (
        <ul className="mt-1 max-h-72 list-disc overflow-y-auto pl-5">
          {state.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
