"use server";

import { redirect } from "next/navigation";
import { appUrl } from "@/lib/env";
import { safePath } from "@/lib/safe-path";
import { createUserClient } from "@/lib/supabase/server";

export async function signIn(form: FormData) {
  const callback = new URL("/auth/callback", appUrl());
  callback.searchParams.set("next", safePath(form.get("next")));
  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callback.toString(),
      // hd narrows Google's account chooser. The callback does the real check.
      queryParams: { hd: "hkbk.edu.in", prompt: "select_account" },
    },
  });
  if (error || !data.url) redirect("/login?error=failed");
  redirect(data.url);
}
