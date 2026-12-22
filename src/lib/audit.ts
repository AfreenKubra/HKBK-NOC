import "server-only";
import { unwrap } from "./action";
import { createServiceClient } from "./supabase/service";

/** Records admin-side changes. Request changes are logged inside the database functions. */
export async function audit(actorEmail: string, action: string, detail: string): Promise<void> {
  unwrap(await createServiceClient().from("audit_log").insert({ actor_email: actorEmail, action, detail }));
}
