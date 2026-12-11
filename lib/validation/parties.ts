/**
 * Form validation for customers and vendors (P2-T4a). zod at the boundary; identifier rules
 * live in lib/domain/parties/identifiers.ts.
 */
import { z } from "zod";
import { checkGstin, checkUdyam, MSME_CATEGORIES } from "@/lib/domain/parties/identifiers";
import { parseAmountInput, type Decimal } from "@/lib/money";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

const days = (label: string, max = 365) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > max) {
        ctx.addIssue({
          code: "custom",
          message: `${label}: a whole number of days from 0 to ${max}`,
        });
        return z.NEVER;
      }
      return n;
    });

const gstin = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v || !v.trim()) return null;
    const r = checkGstin(v);
    if (r.ok) return r.gstin;
    ctx.addIssue({
      code: "custom",
      message:
        r.error === "LENGTH"
          ? `GSTIN has 15 characters (you entered ${v.replace(/\s+/g, "").length}), like 27AAPFU0939F1ZV`
          : r.error === "CHARACTERS"
            ? "GSTIN starts with 2 digits, then only letters and digits"
            : "This GSTIN doesn't look right: check the characters (the last one is a check character)",
    });
    return z.NEVER;
  });

const money = (label: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx): Decimal | null => {
      if (!v || !v.trim()) return null;
      const amount = parseAmountInput(v);
      if (amount) return amount;
      ctx.addIssue({
        code: "custom",
        message: `${label}: enter an amount in ₹, like 5,00,000 (at most 2 decimals)`,
      });
      return z.NEVER;
    });

const common = {
  name: z.string().trim().min(1, "Name is required").max(200),
  phone: text(30),
  email: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(z.string().email("Enter a valid email address").max(254).nullable()),
  // Wider than agreed days: older records may already hold long terms.
  creditTerms: days("Credit days", 3650),
  notes: text(1000),
  gstin,
};

export const CustomerInput = z.object({
  ...common,
  location: text(100),
  creditLimit: money("Credit limit"),
  segment: text(50),
});
export type CustomerData = z.infer<typeof CustomerInput>;

export const VendorInput = z
  .object({
    ...common,
    udyamNumber: z
      .string()
      .optional()
      .transform((v, ctx) => {
        if (!v || !v.trim()) return null;
        const r = checkUdyam(v);
        if (r.ok) return r.udyam;
        ctx.addIssue({
          code: "custom",
          message: "Udyam number should look like UDYAM-MH-26-0012345",
        });
        return z.NEVER;
      }),
    msmeCategory: z.enum(MSME_CATEGORIES).default("UNKNOWN"),
    hasWrittenAgreement: z
      .enum(["", "yes", "no"])
      .optional()
      .transform((v) => (v === "yes" ? true : v === "no" ? false : null)),
    agreedCreditDays: days("Agreed payment days"),
  })
  .refine((v) => v.agreedCreditDays === null || v.hasWrittenAgreement === true, {
    message: 'Agreed payment days need a written agreement: choose "Yes" or leave the days empty',
  });
export type VendorData = z.infer<typeof VendorInput>;

/** First problem as a plain sentence for the form. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the details";
}
