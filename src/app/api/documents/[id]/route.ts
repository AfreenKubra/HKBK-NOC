import { currentUser } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import type { Approval } from "@/lib/types";

/**
 * The condonation document of one request. It is often a medical certificate, so
 * only the student, the class teacher, the HOD and admins can open it.
 */
export async function GET(_: Request, { params }: RouteContext<"/api/documents/[id]">) {
  const notFound = new Response("Document not found.", { status: 404 });
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const service = createServiceClient();
  const { data: request } = await service
    .from("noc_requests")
    .select("student_id, department, condonation_doc_path, approvals(stage, approver_email)")
    .eq("id", id)
    .maybeSingle();
  if (!request?.condonation_doc_path) return notFound;

  const decides =
    user.role === "admin" ||
    (user.role === "hod" && user.department === request.department) ||
    (["staff", "hod"].includes(user.role) &&
      (request.approvals as Pick<Approval, "stage" | "approver_email">[]).some(
        (a) => a.stage.startsWith("condonation") && a.approver_email === user.email,
      ));
  if (request.student_id !== user.id && !decides) return notFound;

  const { data: file, error } = await service.storage.from("condonation").download(request.condonation_doc_path);
  if (error || !file) return notFound;
  return new Response(file.stream(), {
    headers: {
      "Content-Type": request.condonation_doc_path.endsWith(".pdf") ? "application/pdf" : "image/jpeg",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
