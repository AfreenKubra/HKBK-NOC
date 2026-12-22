import "server-only";
import { SheetError } from "./sheets/client";

/** What a form shows after it is submitted. */
export type ActionState = { ok: boolean; message: string; details?: string[] } | null;

/** A rule the person ran into, as opposed to a fault in the app. */
export class UserError extends Error {
  constructor(message: string, readonly details?: string[]) {
    super(message);
  }
}

/** Unwraps a database answer. The transition functions raise NOC01 with text meant for the user. */
export function unwrap<T>(result: { data: T; error: { code?: string; message: string } | null }): T {
  if (result.error?.code === "NOC01") throw new UserError(result.error.message);
  if (result.error) throw new Error(`${result.error.code ?? "database"}: ${result.error.message}`);
  return result.data;
}

/**
 * Runs a server action. Rule violations are shown as written; anything else is
 * logged and shown as a generic message, so no internals reach the browser.
 */
export async function runAction(work: () => Promise<string>): Promise<ActionState> {
  try {
    return { ok: true, message: await work() };
  } catch (error) {
    if (error instanceof UserError) return { ok: false, message: error.message, details: error.details };
    if (error instanceof SheetError) return { ok: false, message: error.message };
    // redirect() works by throwing; Next.js marks those errors with a digest.
    if (error instanceof Error && "digest" in error) throw error;
    console.error(error);
    return { ok: false, message: "Something went wrong and nothing was saved. Try again." };
  }
}
