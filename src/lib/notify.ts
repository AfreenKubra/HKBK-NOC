import "server-only";
import nodemailer from "nodemailer";
import { appUrl } from "./env";
import { createServiceClient } from "./supabase/service";

function transport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST) return null;
  const port = Number(SMTP_PORT ?? 465);
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

/**
 * Sends waiting emails. Runs after each change for that request, and daily for
 * whatever failed or went over the mail provider's limit. Never throws: a mail
 * problem must not undo an approval, and the notification is in the app anyway.
 */
export async function sendPendingEmails(options: { requestId?: string; limit: number }): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  const mail = transport();
  if (!mail) return result;
  try {
    const service = createServiceClient();
    const { data, error } = await service.rpc("claim_notifications", {
      p_limit: options.limit,
      p_request: options.requestId ?? null,
    });
    if (error) throw error;
    for (const row of data as { id: string; user_email: string; message: string }[]) {
      try {
        await mail.sendMail({
          from: process.env.MAIL_FROM ?? process.env.SMTP_USER,
          to: row.user_email,
          subject: "HKBK NOC update",
          text: `${row.message}\n\nOpen your NOC: ${appUrl()}/student\n\nThis is an automatic message.`,
        });
        const marked = await service.from("notifications").update({ sent_at: new Date().toISOString() }).eq("id", row.id);
        if (marked.error) throw marked.error;
        result.sent += 1;
      } catch (error) {
        result.failed += 1;
        console.error(`Email for notification ${row.id} failed`, error);
      }
    }
  } catch (error) {
    console.error("Sending emails failed", error);
  } finally {
    mail.close();
  }
  return result;
}
