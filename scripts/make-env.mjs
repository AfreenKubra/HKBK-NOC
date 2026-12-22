// Writes .env.production.local, ready to paste into Vercel's Environment Variables form.
// Run it on your own computer:
//   node scripts/make-env.mjs <app-url> <supabase-url> <supabase-publishable-key> <service-account-key.json>
// Supabase's secret key is asked for, so it does not end up in your shell history.
// The two random secrets are kept from an earlier run: a new signing secret would
// make every NOC already issued fail its QR check.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const OUTPUT = ".env.production.local";
const [appUrl, supabaseUrl, publishableKey, keyFile] = process.argv.slice(2);
if (!keyFile) {
  console.error("Usage: node scripts/make-env.mjs <app-url> <supabase-url> <supabase-publishable-key> <service-account-key.json>");
  process.exit(1);
}

const account = JSON.parse(readFileSync(keyFile, "utf8"));
if (account.type !== "service_account" || !account.private_key) {
  console.error(`${keyFile} is not a service account key.`);
  process.exit(1);
}

const previous = existsSync(OUTPUT) ? readFileSync(OUTPUT, "utf8") : "";
const keep = (name) => previous.match(new RegExp(`^${name}=(.+)$`, "m"))?.[1] ?? randomBytes(32).toString("hex");

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const secretKey = (await prompt.question("Supabase secret key (sb_secret_...): ")).trim();
prompt.close();
if (!secretKey.startsWith("sb_secret_")) {
  console.error("That is not a secret key. Find it in Supabase under Project Settings > API Keys.");
  process.exit(1);
}

const values = {
  APP_URL: new URL(appUrl).origin,
  NEXT_PUBLIC_SUPABASE_URL: new URL(supabaseUrl).origin,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
  SUPABASE_SECRET_KEY: secretKey,
  GOOGLE_SERVICE_ACCOUNT_BASE64: Buffer.from(JSON.stringify(account)).toString("base64"),
  NOC_SIGNING_SECRET: keep("NOC_SIGNING_SECRET"),
  CRON_SECRET: keep("CRON_SECRET"),
};
writeFileSync(OUTPUT, Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join(""), { mode: 0o600 });
console.log(`Wrote ${OUTPUT}. Paste its contents into Vercel. Share each section sheet with ${account.client_email}`);
