/**
 * A customer's money position (P2-T7a). Pure.
 *
 *   owes       = Σ outstanding on the customer's invoices (cached balance, ADR 0012)
 *   onAccount  = money received but not yet applied to any invoice
 *   net        = owes − onAccount   (negative: the customer has paid ahead)
 *   overLimit  = a credit limit is set and owes > creditLimit
 *
 * The credit limit is compared with what is owed on invoices, before money on account,
 * because money on account can still be refunded or applied elsewhere.
 */
import { add, gt, sub, zero, type Decimal, type MoneyInput } from "@/lib/money";

export type CustomerPosition = {
  owes: Decimal;
  onAccount: Decimal;
  net: Decimal;
  overLimit: boolean;
};

export function customerPosition(input: {
  outstanding: readonly MoneyInput[];
  onAccount: MoneyInput;
  creditLimit?: MoneyInput | null;
}): CustomerPosition {
  const owes = input.outstanding.reduce<Decimal>((s, o) => add(s, o), zero());
  const onAccount = add(zero(), input.onAccount);
  const overLimit =
    input.creditLimit !== null && input.creditLimit !== undefined && gt(owes, input.creditLimit);
  return { owes, onAccount, net: sub(owes, onAccount), overLimit };
}
