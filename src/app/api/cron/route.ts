import { timingSafeEqual } from "node:crypto";
import { sendPendingEmails } from "@/lib/notify";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 60;

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Daily: touches the database so Supabase does not pause it, and retries unsent emails. */
export async function GET(request: Request) {
  if (!authorised(request)) return new Response("Unauthorized", { status: 401 });
  const { error } = await createServiceClient().from("settings").select("id").single();
  if (error) {
    console.error("Keep-alive query failed", error);
    return Response.json({ ok: false }, { status: 500 });
  }
  const emails = await sendPendingEmails({ limit: 40 });
  return Response.json({ ok: true, emails });
}
