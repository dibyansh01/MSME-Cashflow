import { Prisma } from "@prisma/client";
import {
  d,
  zero,
  add,
  sub,
  pct,
  div,
  roundHalfUp2,
  isZero,
  type MoneyInput,
} from "@/lib/money";

export interface GstCalculationResult {
  baseAmount: Prisma.Decimal;
  gstAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
}

/**
 * Calculates GST components (base, tax, total) using arbitrary precision Decimal math.
 * For inclusive amounts, uses statutory residual balancing (tax = gross - base) to guarantee
 * zero-loss exact penny balance (baseAmount + gstAmount === totalAmount).
 */
export function calculateGstAmounts({
  amountEntered,
  gstRate,
  isGstInclusive,
}: {
  amountEntered: MoneyInput;
  gstRate?: number | string | Prisma.Decimal | null;
  isGstInclusive: boolean;
}): GstCalculationResult {
  const entered = roundHalfUp2(amountEntered ?? 0);

  if (!gstRate || isZero(gstRate)) {
    return {
      baseAmount: entered,
      gstAmount: zero(),
      totalAmount: entered,
    };
  }

  const rate = d(gstRate);

  if (!isGstInclusive) {
    const baseAmount = entered;
    const gstAmount = roundHalfUp2(pct(baseAmount, rate));
    const totalAmount = add(baseAmount, gstAmount);
    return {
      baseAmount,
      gstAmount,
      totalAmount,
    };
  }

  // GST Inclusive:
  // base = roundHalfUp2( totalAmount / (1 + rate / 100) )
  // gstAmount = totalAmount - baseAmount (statutory residual balancing)
  const totalAmount = entered;
  const rateFactor = add(1, div(rate, 100));
  const baseAmount = roundHalfUp2(div(totalAmount, rateFactor));
  const gstAmount = sub(totalAmount, baseAmount);

  return {
    baseAmount,
    gstAmount,
    totalAmount,
  };
}
