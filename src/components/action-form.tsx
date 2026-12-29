"use client";

import * as m from "motion/react-m";
import { startTransition, useActionState, useEffect, useRef, type ComponentProps, type CSSProperties, type FormEvent } from "react";
import type { ActionState } from "@/lib/action";
import { toast } from "./toaster";

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

/**
 * A form bound to a server action. It shows the outcome under the fields, blocks a
 * second submit while one is running, and keeps what was typed if the action fails.
 *
 * With announce, success is shown as a toast instead. Use it for forms that leave the
 * page when they succeed, because their own message would leave with them.
 */
export function ActionForm({
  action,
  children,
  confirm,
  resetOnSuccess = true,
  announce = false,
  ...props
}: Omit<ComponentProps<"form">, "action" | "onSubmit"> & { action: Action; confirm?: string; resetOnSuccess?: boolean; announce?: boolean }) {
  const [state, dispatch, pending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await action(previous, data);
    if (announce && result?.ok) toast(result.message);
    return result;
  }, null);
  const form = useRef<HTMLFormElement>(null);
  const nextRow = useRef<Element | null>(null);

  const message = useRef<HTMLDivElement>(null);

  // A long form can be sent from far above its end, where a problem is shown.
  useEffect(() => {
    if (state && !state.ok) message.current?.scrollIntoView({ block: "nearest" });
  }, [state]);

  // When a decided row leaves the list, the keyboard moves on to the row after it.
  useEffect(
    () => () => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && nextRow.current?.isConnected) nextRow.current.querySelector<HTMLElement>("button")?.focus();
    },
    [],
  );

  useEffect(() => {
    if (state?.ok && resetOnSuccess) form.current?.reset();
  }, [state, resetOnSuccess]);

  // React clears a form after its action runs, even a failed one, so submit by hand.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    const row = event.currentTarget.closest("li");
    nextRow.current = row?.nextElementSibling ?? row?.previousElementSibling ?? null;
    startTransition(() => dispatch(data));
  }

  return (
    <form {...props} ref={form} action={dispatch} onSubmit={submit}>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      <div ref={message} className="scroll-mt-4 scroll-mb-24">
        <FormMessage state={pending || (announce && state?.ok) ? null : state} />
      </div>
      {pending && (
        <p role="status" className="dots mt-3 text-sm font-medium">
          Working
          <span>.</span>
          <span style={{ "--i": 1 } as CSSProperties}>.</span>
          <span style={{ "--i": 2 } as CSSProperties}>.</span>
        </p>
      )}
    </form>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <m.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      role={state.ok ? "status" : "alert"}
      className={`mt-4 ${state.ok ? "text-pass" : "w-fit border border-stop bg-white px-5 py-3.5 text-stop"}`}
    >
      <p className="font-medium">{state.message}</p>
      {state.details && (
        <ul className="mt-1 max-h-72 list-disc overflow-y-auto pl-5">
          {state.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </m.div>
  );
}
