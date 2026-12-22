import "server-only";
import { randomUUID } from "node:crypto";
import { unwrap, UserError } from "./action";
import { createServiceClient } from "./supabase/service";

const MAX_BYTES = 2 * 1024 * 1024;

/** Judges a file by its first bytes; the name and type the browser sends prove nothing. */
export function sniffDocument(bytes: Uint8Array): { extension: string; type: string } | null {
  const starts = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return { extension: "pdf", type: "application/pdf" };
  if (starts(0xff, 0xd8, 0xff)) return { extension: "jpg", type: "image/jpeg" };
  return null;
}

export async function storeCondonationDocument(requestId: string, file: FormDataEntryValue | null): Promise<string> {
  if (!(file instanceof File) || file.size === 0) throw new UserError("Choose a PDF or JPG file.");
  if (file.size > MAX_BYTES) throw new UserError("The file is larger than 2 MB. Scan it at a lower quality and try again.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffDocument(bytes);
  if (!kind) throw new UserError("Only PDF and JPG files are accepted.");
  const path = `${requestId}/${randomUUID()}.${kind.extension}`;
  const { error } = await createServiceClient().storage.from("condonation").upload(path, bytes, { contentType: kind.type });
  unwrap({ data: null, error });
  return path;
}
