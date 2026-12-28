/**
 * Reads for the receipt screens (P2-T2b). Tenant-scoped client in, plain rows out: amounts
 * are passed to client components as text, never as JavaScript numbers.
 */
import { isOverdue } from "@/lib/domain/receivables/aging";
import { onAccount } from "@/lib/domain/receivables/allocation";
import { d, formatINR, sub, type Decimal } from "@/lib/money";
import { formatDateOnly, todayIST } from "@/lib/utils/date";
import type { getTenantClient } from "@/lib/db/tenant";

type Db = ReturnType<typeof getTenantClient>;

export type OpenInvoiceRow = {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate: string;
  outstanding: string;
  outstandingLabel: string;
  overdue: boolean;
};

type InvoiceRow = {
  id: string;
  invoiceNo: string;
  invoiceDate: Date;
  dueDate: Date;
  outstandingAmount: Decimal;
};

/**
 * A customer's unpaid invoices, oldest due first (the order money is applied in), for display.
 * Uses the cached balance; the receipt service re-reads every balance from the ledger.
 */
export async function openInvoiceRows(db: Db, customerId: string): Promise<OpenInvoiceRow[]> {
  const today = todayIST();
  const rows = await db.invoice.findMany({
    where: { customerId, outstandingAmount: { gt: 0 } },
    orderBy: [{ dueDate: "asc" }, { invoiceDate: "asc" }, { id: "asc" }],
    select: { id: true, invoiceNo: true, invoiceDate: true, dueDate: true, outstandingAmount: true },
  });
  return rows.map((r: InvoiceRow) => ({
    id: r.id,
    invoiceNo: r.invoiceNo,
    invoiceDate: formatDateOnly(r.invoiceDate),
    dueDate: formatDateOnly(r.dueDate),
    outstanding: d(r.outstandingAmount).toFixed(2),
    outstandingLabel: formatINR(r.outstandingAmount),
    overdue: isOverdue({ outstanding: r.outstandingAmount, dueDate: r.dueDate }, today),
  }));
}

/**
 * Money held on account across the company's receipts, optionally for one customer.
 * Opening receipts are included but always fully allocated, so they add nothing.
 */
export async function totalOnAccount(db: Db, customerId?: string): Promise<Decimal> {
  const where = customerId ? { customerId } : {};
  const [received, allocated] = await Promise.all([
    db.receipt.aggregate({ _sum: { amount: true }, where }),
    db.receiptAllocation.aggregate({
      _sum: { amount: true },
      where: customerId ? { receipt: { customerId } } : {},
    }),
  ]);
  return sub(d(received._sum.amount ?? 0), d(allocated._sum.amount ?? 0));
}

/** Money on account per customer, for a page of customers (two aggregates each, in parallel). */
export async function onAccountByCustomer(db: Db, customerIds: readonly string[]): Promise<Map<string, Decimal>> {
  const totals = await Promise.all(customerIds.map((id) => totalOnAccount(db, id)));
  return new Map(customerIds.map((id, i) => [id, totals[i]]));
}

/** Money on account of every customer of the company that has some (one pass, for the forecast). */
export async function onAccountForAll(db: Db): Promise<Map<string, Decimal>> {
  const [receipts, allocated] = await Promise.all([
    db.receipt.findMany({ where: { isOpening: false }, select: { id: true, customerId: true, amount: true } }) as Promise<
      { id: string; customerId: string; amount: Decimal }[]
    >,
    db.receiptAllocation.groupBy({ by: ["receiptId"], _sum: { amount: true } }) as Promise<
      { receiptId: string; _sum: { amount: Decimal | null } }[]
    >,
  ]);
  const used = new Map(allocated.map((a) => [a.receiptId, d(a._sum.amount ?? 0)]));
  const out = new Map<string, Decimal>();
  for (const r of receipts) {
    const left = onAccount(d(r.amount), [used.get(r.id) ?? d(0)]);
    if (left.isZero()) continue;
    out.set(r.customerId, (out.get(r.customerId) ?? d(0)).add(left));
  }
  return out;
}

/** Money one receipt still holds on account. */
export function receiptOnAccount(receipt: { amount: Decimal; allocations: { amount: Decimal }[] }): Decimal {
  return onAccount(d(receipt.amount), receipt.allocations.map((a) => d(a.amount)));
}

/** Today's date (India) as YYYY-MM-DD, for date inputs. */
export function todayInputValue(): string {
  return todayIST().toISOString().slice(0, 10);
}
