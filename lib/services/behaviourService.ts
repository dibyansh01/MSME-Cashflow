/**
 * Customer payment behaviour (P4-T2): loads settled invoices and decided promises, then calls the
 * pure lib/domain/receivables/behaviour.ts. Computed on demand (one query per input, the whole
 * company at once: segment and company pools need every customer even when one is asked for).
 * A stored, job-refreshed copy can follow with the scheduler (P4-T8) if this gets slow.
 */
import { customerBehaviour, LOOKBACK_DAYS, type Behaviour, type SettledInvoice } from "@/lib/domain/receivables/behaviour";
import { PROMISE_LOOKBACK_DAYS } from "@/lib/domain/receivables/risk";
import { addDays, todayIST } from "@/lib/utils/date";
import type { getTenantClient } from "@/lib/db/tenant";
import { listPromises } from "./promiseService";

type Db = ReturnType<typeof getTenantClient>;

type StoredSettled = {
  customerId: string;
  dueDate: Date;
  allocations: { receipt: { receivedOn: Date; isOpening: boolean } }[];
  adjustments: { id: string }[];
};

/** Payment behaviour of every customer of the company, keyed by customer id. */
export async function getCustomerBehaviour(db: Db, today: Date = todayIST()): Promise<Map<string, Behaviour>> {
  const since = addDays(today, -LOOKBACK_DAYS);
  const [customers, invoices, promises] = await Promise.all([
    db.customer.findMany({ select: { id: true, segment: true } }) as Promise<{ id: string; segment: string | null }[]>,
    // Fully settled invoices with a real (non-opening) receipt in the lookback.
    db.invoice.findMany({
      where: {
        outstandingAmount: 0,
        allocations: { some: { receipt: { isOpening: false, receivedOn: { gte: since, lte: today } } } },
      },
      select: {
        customerId: true,
        dueDate: true,
        allocations: { select: { receipt: { select: { receivedOn: true, isOpening: true } } } },
        adjustments: { where: { type: "WRITE_OFF" }, select: { id: true } },
      },
    }) as Promise<StoredSettled[]>,
    listPromises(db, { sinceDays: PROMISE_LOOKBACK_DAYS, today }),
  ]);

  const settled: SettledInvoice[] = [];
  for (const inv of invoices) {
    // Written off, or partly paid before the app (opening: no real date): not paying behaviour.
    // Settled date = the last receipt, as spec D4a says, even if a credit note or discount closed the
    // rest later (such an invoice can look early).
    if (inv.adjustments.length || inv.allocations.some((a) => a.receipt.isOpening)) continue;
    let last = inv.allocations[0].receipt.receivedOn;
    for (const a of inv.allocations) if (a.receipt.receivedOn > last) last = a.receipt.receivedOn;
    settled.push({ customerId: inv.customerId, dueDate: inv.dueDate, settledOn: last });
  }

  const decided = new Map<string, { kept: number; broken: number }>();
  for (const p of promises) {
    if (p.status === "OPEN") continue;
    const e = decided.get(p.customerId) ?? { kept: 0, broken: 0 };
    if (p.status === "KEPT") e.kept++;
    else e.broken++;
    decided.set(p.customerId, e);
  }

  return customerBehaviour({ today, settled, customers, promises: decided });
}
