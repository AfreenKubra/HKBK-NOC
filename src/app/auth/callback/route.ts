import { NextResponse, type NextRequest } from "next/server";
import { isTrustedIdentity } from "@/lib/auth";
import { linkStudent } from "@/lib/roster";
import { safePath } from "@/lib/safe-path";
import { appUrl } from "@/lib/env";
import { createServiceClient } from "@/lib/supabase/service";
import { createUserClient } from "@/lib/supabase/server";
import { normalizeEmail } from "@/lib/usn";

export async function GET(request: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, appUrl()));
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return to("/login?error=failed");

  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return to("/login?error=failed");

  const { user } = data;
  if (!isTrustedIdentity(user.email, user.app_metadata)) {
    await supabase.auth.signOut({ scope: "local" });
    return to("/login?error=domain");
  }

  const email = normalizeEmail(user.email);
  const service = createServiceClient();
  const saved = await service
    .from("profiles")
    .upsert({ id: user.id, email, full_name: user.user_metadata?.full_name ?? null }, { onConflict: "id" });
  if (saved.error) throw new Error(`Saving the profile failed: ${saved.error.message}`);

  const role = await service.from("staff_roles").select("role").eq("email", email).maybeSingle();
  if (!role.error && !role.data) {
    // The student page offers another try, so a busy Google Sheet must not block sign-in.
    await linkStudent({ id: user.id, email }).catch((cause) => console.error("Linking the USN at sign-in failed", cause));
  }
  return to(safePath(request.nextUrl.searchParams.get("next")));
}
