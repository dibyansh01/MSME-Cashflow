/**
 * Party identifiers (P2-T4, plan C12/C13). Pure.
 *
 * GSTIN: 15 characters = 2-digit state code + 10-character PAN (5 letters, 4 digits, 1 letter)
 * + entity number (1-9 or A-Z) + "Z" + check character. The check character is the standard
 * mod-36 check digit over the first 14 characters (factors 1, 2, 1, 2, …; each product split
 * into quotient and remainder by 36). Format validation only: it doesn't confirm the number
 * is registered.
 *
 * Udyam registration number: "UDYAM-" + 2-letter state + "-" + 2 digits + "-" + 7 digits.
 */

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const UDYAM_SHAPE = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/;

/** Upper-case, spaces removed: how a GSTIN or Udyam number is stored. */
export function normaliseId(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

export type GstinCheck =
  { ok: true; gstin: string } | { ok: false; error: "FORMAT" | "CHECK_CHARACTER" };

/** Validates a GSTIN after normalising it. */
export function checkGstin(value: string): GstinCheck {
  const gstin = normaliseId(value);
  if (!GSTIN_SHAPE.test(gstin)) return { ok: false, error: "FORMAT" };
  if (gstinCheckChar(gstin.slice(0, 14)) !== gstin[14])
    return { ok: false, error: "CHECK_CHARACTER" };
  return { ok: true, gstin };
}

/** The PAN inside a valid GSTIN (characters 3–12). */
export function panOfGstin(gstin: string): string {
  return gstin.slice(2, 12);
}

export function checkUdyam(value: string): { ok: true; udyam: string } | { ok: false } {
  const udyam = normaliseId(value);
  return UDYAM_SHAPE.test(udyam) ? { ok: true, udyam } : { ok: false };
}

/** As printed on the vendor's Udyam certificate; UNKNOWN until someone checks. */
export const MSME_CATEGORIES = ["MICRO", "SMALL", "MEDIUM", "NONE", "UNKNOWN"] as const;
export type MsmeCategory = (typeof MSME_CATEGORIES)[number];
