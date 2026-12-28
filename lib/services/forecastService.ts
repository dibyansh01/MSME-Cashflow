/**
 * 13-week cash forecast (P4-T3): loads open invoices, open promises, customer behaviour, open vendor
 * bills, commitments and cash today, then calls the pure lib/domain/cashflow/forecast.ts.
 */
import { buildForecast, type Forecast } from "@/lib/domain/cashflow/forecast";
import type { Frequency } from "@/lib/domain/cashflow/commitments";
import { d, type Decimal } from "@/lib/money";
import { todayIST } from "@/lib/utils/date";
import type { getTenantClient } from "@/lib/db/tenant";
import { getCashPosition } from "./cashService";
import { getCustomerBehaviour } from "./behaviourService";
import { listPromises } from "./promiseService";
import { onAccountForAll } from "./receiptReads";

type Db = ReturnType<typeof getTenantClient>;

export async function getForecast(db: Db, today: Date = todayIST()): Promise<Forecast> {
  const [cash, invoices, promises, behaviour, bills, commitments, onAccount] = await Promise.all([
    getCashPosition(db, today),
    db.invoice.findMany({
      where: { outstandingAmount: { gt: 0 } },
      select: { id: true, customerId: true, dueDate: true, outstandingAmount: true },
    }) as Promise<{ id: string; customerId: string; dueDate: Date; outstandingAmount: Decimal }[]>,
    // Promises due today or later (sinceDays 0): the open ones.
    listPromises(db, { sinceDays: 0, today }),
    getCustomerBehaviour(db, today),
    db.vendorInvoice.findMany({
      where: { outstandingAmount: { gt: 0 } },
      select: { id: true, vendorId: true, dueDate: true, outstandingAmount: true },
    }) as Promise<{ id: string; vendorId: string; dueDate: Date; outstandingAmount: Decimal }[]>,
    db.commitment.findMany({
      where: { active: true },
      select: { frequency: true, firstDueOn: true, endsOn: true, amount: true, active: true },
    }) as Promise<{ frequency: Frequency; firstDueOn: Date; endsOn: Date | null; amount: Decimal; active: boolean }[]>,
    onAccountForAll(db),
  ]);
  return buildForecast({
    today,
    cash,
    invoices: invoices.map((i) => ({ id: i.id, customerId: i.customerId, dueDate: i.dueDate, outstanding: d(i.outstandingAmount) })),
    promises: promises
      .filter((p) => p.status === "OPEN")
      .map((p) => ({ customerId: p.customerId, invoiceId: p.invoiceId, promisedFor: p.promisedFor, remaining: p.short })),
    behaviour,
    onAccount,
    bills: bills.map((b) => ({ id: b.id, vendorId: b.vendorId, dueDate: b.dueDate, outstanding: d(b.outstandingAmount) })),
    commitments: commitments.map((c) => ({ ...c, amount: d(c.amount) })),
  });
}
