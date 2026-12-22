import { z } from "zod";
import { answer } from "@/lib/agent/chat";
import { currentUser } from "@/lib/auth";
import { loadStudentRequest } from "@/lib/student";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 60;

const DAILY_LIMIT = 20;

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "model"]), text: z.string().trim().min(1).max(5000) }))
    .min(1)
    .max(7)
    .refine((messages) => messages.at(-1)?.role === "user" && messages.at(-1)!.text.length <= 500),
});

const refuse = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user || !["student", "admin"].includes(user.role)) return refuse(403, "Only students can use the assistant.");
  if (!process.env.GEMINI_API_KEY) return refuse(503, "The assistant is switched off.");
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return refuse(400, "Ask a question of up to 500 characters.");

  try {
    const { data: allowed, error } = await createServiceClient().rpc("use_chat_message", {
      p_user: user.id,
      p_daily_limit: DAILY_LIMIT,
    });
    if (error) throw error;
    if (!allowed) return refuse(429, `You have used today's ${DAILY_LIMIT} questions. Your status above is always up to date.`);

    const { request: noc, approvals, window } = await loadStudentRequest(user);
    // The model's first turn cannot be its own, which trimming the history may cause.
    const messages = body.data.messages.slice(body.data.messages.findIndex((m) => m.role === "user"));
    const reply = await answer(messages, {
      request: noc,
      approvals,
      window,
      names: [user.name, noc?.student_name ?? null, ...approvals.map((a) => a.approver_name)],
    });
    return Response.json({ reply });
  } catch (error) {
    console.error("Chat failed", error);
    return refuse(503, "The assistant is not available right now. Your status and next steps above are still correct.");
  }
}
