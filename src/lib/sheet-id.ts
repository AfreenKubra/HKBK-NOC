/** Accepts a Google Sheet's address or its bare id. */
export function parseSheetId(input: string): string | null {
  const value = input.trim();
  const fromUrl = value.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/)?.[1];
  if (fromUrl) return fromUrl;
  return /^[\w-]{20,}$/.test(value) ? value : null;
}
