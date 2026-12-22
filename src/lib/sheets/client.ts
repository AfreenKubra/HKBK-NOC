import "server-only";
import { createSign } from "node:crypto";
import { requireEnv } from "@/lib/env";
import type { Rows, SheetTabs } from "./parse";

const API = process.env.GOOGLE_SHEETS_API_BASE ?? "https://sheets.googleapis.com";

/** A problem worth showing to the person using the app. */
export class SheetError extends Error {}

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri: string;
}

function serviceAccount(): ServiceAccount {
  // Base64, because the key's line breaks rarely survive being pasted into a settings form.
  return JSON.parse(Buffer.from(requireEnv("GOOGLE_SERVICE_ACCOUNT_BASE64"), "base64").toString("utf8"));
}

export function serviceAccountEmail(): string | null {
  return process.env.GOOGLE_SERVICE_ACCOUNT_BASE64 ? serviceAccount().client_email : null;
}

let cachedToken: { value: string; expiresAt: number } | null = null;

/** Service-account sign-in: a signed JWT exchanged for an access token that lasts an hour. */
async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const account = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: account.token_uri,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key, "base64url");
  const response = await fetch(account.token_uri, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google sign-in failed (${response.status}): ${await response.text()}`);
  const token: { access_token: string; expires_in: number } = await response.json();
  cachedToken = { value: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
  return cachedToken.value;
}

async function get(path: string): Promise<unknown> {
  // Google allows about 60 reads a minute per account, which a class applying
  // together can reach, so a busy answer gets one more try.
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API}/v4/spreadsheets/${path}`, {
      headers: { Authorization: `Bearer ${await accessToken()}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return response.json();
    if (response.status === 429 || response.status >= 500) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        continue;
      }
      throw new SheetError("Google Sheets is busy right now. Try again in a minute.");
    }
    if (response.status === 403 || response.status === 404) {
      throw new SheetError(`The section sheet cannot be opened. Share it as Viewer with ${serviceAccountEmail()}.`);
    }
    throw new Error(`Google Sheets answered ${response.status}: ${await response.text()}`);
  }
}

export async function listTabs(sheetId: string): Promise<string[]> {
  const data = (await get(`${encodeURIComponent(sheetId)}?fields=sheets.properties.title`)) as {
    sheets: { properties: { title: string } }[];
  };
  return data.sheets.map((sheet) => sheet.properties.title);
}

async function readTabs(sheetId: string, tabs: string[]): Promise<Rows[]> {
  // UNFORMATTED_VALUE avoids "74.6" shown as "75".
  const query = new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE" });
  // Wide, because every subject in an attendance sheet takes two columns.
  for (const tab of tabs) query.append("ranges", `'${tab.replaceAll("'", "''")}'!A:CZ`);
  const data = (await get(`${encodeURIComponent(sheetId)}/values:batchGet?${query}`)) as {
    valueRanges: { values?: Rows }[];
  };
  return data.valueRanges.map((range) => range.values ?? []);
}

/** Reads the department's attendance sheet and the section's contacts sheet together. */
export async function readSection(section: {
  sheet_id: string;
  sheet_tab: string;
  contacts_sheet_id: string;
  has_electives: boolean;
}): Promise<SheetTabs> {
  const [[attendance], [students, faculty, electives]] = await Promise.all([
    readTabs(section.sheet_id, [section.sheet_tab]),
    readTabs(section.contacts_sheet_id, ["Students", "Faculty", ...(section.has_electives ? ["Electives"] : [])]),
  ]);
  return { attendance, students, faculty, electives: section.has_electives ? electives : null };
}
