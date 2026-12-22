export const COLLEGE_DOMAIN = "@hkbk.edu.in";

export function normalizeUsn(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Exactly one @, so "x@evil.com@hkbk.edu.in" does not pass. */
export function isCollegeEmail(value: string): boolean {
  return /^[^\s@]+@hkbk\.edu\.in$/.test(normalizeEmail(value));
}

/** VTU format: region, college code, admission year, branch, roll number (1HK22AI001). */
export function isUsn(value: string): boolean {
  return /^\d[A-Z]{2}\d{2}[A-Z]{2}\d{3}$/.test(value);
}
