"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { sectionName } from "@/lib/college";
import { createServiceClient } from "@/lib/supabase/service";

/** Saves the section's class teacher and who teaches each of its subjects. */
export async function saveTeachers(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const service = createServiceClient();
    const chosen = (value: FormDataEntryValue | undefined) => String(value ?? "") || null;
    const section = unwrap(
      await service
        .from("sections")
        .update({ class_teacher_email: chosen(form.get("class_teacher") ?? undefined) })
        .eq("id", form.get("id"))
        .select()
        .single(),
    );
    const teachers = form.getAll("teacher");
    const rows = form.getAll("subject").map((subject, i) => ({
      section_id: section.id,
      subject_id: String(subject),
      faculty_email: chosen(teachers[i]),
    }));
    if (rows.length > 0) unwrap(await service.from("allotments").upsert(rows, { onConflict: "section_id,subject_id" }));
    await audit(user.email, "teachers allotted", sectionName(section));
    revalidatePath("/admin", "layout");
    const open = rows.filter((row) => !row.faculty_email).length;
    return open > 0 ? `Saved. ${open} still without a teacher, so nobody in this section can apply yet.` : "Saved.";
  });
}
