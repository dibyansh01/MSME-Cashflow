/**
 * Form validation for customers and vendors (P2-T4a). zod at the boundary; identifier rules
 * live in lib/domain/parties/identifiers.ts.
 */
import { z } from "zod";
import { checkGstin, checkUdyam, MSME_CATEGORIES } from "@/lib/domain/parties/identifiers";
import { d, isNegative, MoneyError, type Decimal } from "@/lib/money";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

const days = (label: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 365) {
        ctx.addIssue({ code: "custom", message: `${label}: a whole number of days from 0 to 365` });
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
        r.error === "FORMAT"
          ? "GSTIN should be 15 characters, like 27AAPFU0939F1ZV"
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
      try {
        const amount = d(v.replace(/,/g, "").trim());
        if (isNegative(amount) || amount.decimalPlaces() > 2) throw new MoneyError("bad");
        return amount;
      } catch (e) {
        if (!(e instanceof MoneyError)) throw e;
        ctx.addIssue({
          code: "custom",
          message: `${label}: enter an amount in ₹ (at most 2 decimals)`,
        });
        return z.NEVER;
      }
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
  creditTerms: days("Credit terms"),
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

export const VendorInput = z.object({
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
});
export type VendorData = z.infer<typeof VendorInput>;

/** First problem as a plain sentence for the form. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the details";
}
