/**
 * Free-tier Gemini may use what it receives, so names, USNs and addresses are taken
 * out of everything a person typed: the student's messages and approvers' reasons.
 */
export function redact(text: string, names: (string | null)[]): string {
  let result = text
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/\b\d\s?[a-z]{2}\s?\d{2}\s?[a-z]{2}\s?\d{3}\b/gi, "[USN]")
    .replace(/(?:\+91[\s-]?)?\b\d{5}[\s-]?\d{5}\b/g, "[phone]");
  const parts = names
    .flatMap((name) => (name ?? "").split(/[\s.]+/))
    // Initials and "Dr" would blank out ordinary words.
    .filter((part) => part.length >= 3)
    .sort((a, b) => b.length - a.length);
  for (const part of new Set(parts)) {
    const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, "giu"), "[name]");
  }
  return result;
}
