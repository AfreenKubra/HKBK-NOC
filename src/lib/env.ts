import "server-only";

/** Reads a required variable, failing with its name rather than a confusing error later. */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

export function appUrl(): string {
  return requireEnv("APP_URL").replace(/\/+$/, "");
}
