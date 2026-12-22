import { currentUser } from "@/lib/auth";
import { renderNoc } from "@/lib/pdf";
import { sortApprovals } from "@/lib/student";
import { createUserClient } from "@/lib/supabase/server";
import type { Approval, NocRequest } from "@/lib/types";

export async function GET(_: Request, { params }: RouteContext<"/api/noc/[id]">) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const supabase = await createUserClient();
  const { data } = await supabase
    .from("noc_requests")
    .select("*, exam_windows(name), approvals(*)")
    .eq("id", id)
    .eq("student_id", user.id)
    .in("status", ["approved", "hall_ticket_issued"])
    .maybeSingle();
  if (!data) return new Response("No approved NOC here.", { status: 404 });

  const request = data as NocRequest & {
    noc_number: string;
    issued_at: string;
    exam_windows: { name: string };
    approvals: Approval[];
  };
  const pdf = await renderNoc(request, sortApprovals(request.approvals), request.exam_windows.name);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${request.noc_number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
