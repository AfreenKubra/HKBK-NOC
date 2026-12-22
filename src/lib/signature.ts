import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { appUrl, requireEnv } from "./env";

function sign(requestId: string, nocNumber: string): Buffer {
  return createHmac("sha256", requireEnv("NOC_SIGNING_SECRET")).update(`${requestId}\n${nocNumber}`).digest();
}

/** The address inside the QR code. It opens the live record, so the printout itself proves nothing. */
export function verifyUrl(requestId: string, nocNumber: string): string {
  const query = new URLSearchParams({ id: requestId, sig: sign(requestId, nocNumber).toString("base64url") });
  return `${appUrl()}/verify?${query}`;
}

export function isValidSignature(requestId: string, nocNumber: string, signature: string): boolean {
  const expected = sign(requestId, nocNumber);
  const given = Buffer.from(signature, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
