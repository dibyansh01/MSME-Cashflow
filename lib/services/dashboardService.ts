import { getTenantClient } from '@/lib/db/tenant';
import { getNextNDays, todayIST } from '@/lib/utils/date';
import { getCustomerRiskSummary } from '@/lib/services/customerRiskService';
import { daysOverdue, agingBucket } from '@/lib/domain/receivables/aging';
import {
    d,
    zero,
    add,
    sub,
    mul,
    div,
    gt,
    roundHalfUp2,
    type Decimal,
} from '@/lib/money';

export interface DateRange {
    from: Date;
    to: Date;
}

export async function getDashboardData(range?: DateRange, orgId?: string) {
    const db = getTenantClient(orgId);
    // Default to Next 30 Days if no range provided
    const defaultRange = getNextNDays(30);
    const from = range?.from || new Date(); // Today
    const to = range?.to || defaultRange.future;

    // Ensure 'to' is end of day for inclusive filtering
    const toEndOfDay = new Date(to);
    toEndOfDay.setHours(23, 59, 59, 999);

    const fromStartOfDay = new Date(from);
    fromStartOfDay.setHours(0, 0, 0, 0);

    // ============================================
    // 1. CASH-IN SNAPSHOT (FILTERED BY DATE)
    // ============================================

    // Filter Invoices by Date Range
    const invoices = await db.invoice.findMany({
        where: {
            invoiceDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            }
        },
        include: { customer: true },
    });

    let totalInvoiced = zero();
    let totalCollected = zero();
    let totalOutstanding = zero();
    let totalOverdue = zero();

    // Money is summed as Decimal and converted to numbers only for the chart JSON at the end.
    const agingTotals = { '0-30': zero(), '31-60': zero(), '61-90': zero(), '90+': zero() };
    const customerOverdueMap: Record<string, { customerName: string; amount: Decimal }> = {};
    const today = todayIST();

    for (const inv of invoices) {
        totalInvoiced = add(totalInvoiced, inv.invoiceAmount);
        totalCollected = add(totalCollected, inv.paidAmount);
        totalOutstanding = add(totalOutstanding, inv.outstandingAmount);

        if (gt(inv.outstandingAmount, 0)) {
            const days = daysOverdue(inv.dueDate, today);

            if (days > 0) {
                totalOverdue = add(totalOverdue, inv.outstandingAmount);

                const bucket = agingBucket(days);
                if (bucket !== 'CURRENT') {
                    agingTotals[bucket] = add(agingTotals[bucket], inv.outstandingAmount);
                }

                if (!customerOverdueMap[inv.customerId]) {
                    customerOverdueMap[inv.customerId] = {
                        customerName: inv.customer.name,
                        amount: zero(),
                    };
                }
                customerOverdueMap[inv.customerId].amount = add(
                    customerOverdueMap[inv.customerId].amount,
                    inv.outstandingAmount
                );
            }
        }
    }

    const actualCollections = await db.paymentEntry.aggregate({
        _sum: { amount: true },
        where: {
            paymentDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            }
        }
    });
    totalCollected = actualCollections._sum.amount ? d(actualCollections._sum.amount) : zero();

    const topDefaulters = Object.values(customerOverdueMap)
        .sort((a, b) => (gt(a.amount, b.amount) ? -1 : gt(b.amount, a.amount) ? 1 : 0))
        .slice(0, 5)
        .map((c) => ({ customerName: c.customerName, amount: roundHalfUp2(c.amount).toNumber() }));
    const agingBuckets = Object.fromEntries(
        Object.entries(agingTotals).map(([k, v]) => [k, roundHalfUp2(v).toNumber()])
    ) as Record<keyof typeof agingTotals, number>;

    const overdueCustomersCount = Object.keys(customerOverdueMap).length;

    // ============================================
    // 2. CASH-OUT & NET CASH (FILTERED BY DATE)
    // ============================================

    const expenses = await db.expense.aggregate({
        _sum: { amount: true },
        where: {
            expenseDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            }
        }
    });
    const totalExpenseAmount = expenses._sum.amount ? d(expenses._sum.amount) : zero();

    const vendorPayments = await db.vendorPayment.aggregate({
        _sum: { amount: true },
        where: {
            paymentDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            }
        }
    });
    const totalVendorPaymentAmount = vendorPayments._sum.amount ? d(vendorPayments._sum.amount) : zero();

    const totalCashOut = add(totalExpenseAmount, totalVendorPaymentAmount);
    const netCashPosition = sub(totalCollected, totalCashOut);

    // ============================================
    // 3. VENDOR PAYABLES (FILTERED BY DATE - Invoices generated)
    // ============================================
    const vendorInvoices = await db.vendorInvoice.findMany({
        where: {
            invoiceDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            }
        }
    });

    let totalVendorOutstanding = zero();
    let totalVendorOverdue = zero();

    for (const vinv of vendorInvoices) {
        totalVendorOutstanding = add(totalVendorOutstanding, vinv.outstandingAmount);
        if (gt(vinv.outstandingAmount, 0)) {
            if (daysOverdue(vinv.dueDate, today) > 0) {
                totalVendorOverdue = add(totalVendorOverdue, vinv.outstandingAmount);
            }
        }
    }

    // ============================================
    // 4. SMART CASH FLOW (ACTUALS + PROJECTIONS)
    // ============================================

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    let pastInflows = zero();
    let pastOutflows = zero();
    let futureInflows = zero();
    let futureOutflows = zero();

    // --- PAST: ACTUALS ---
    if (fromStartOfDay < todayStart) {
        const pastEnd = toEndOfDay < todayStart ? toEndOfDay : new Date(todayStart.getTime() - 1);

        const collections = await db.paymentEntry.aggregate({
            _sum: { amount: true },
            where: {
                paymentDate: {
                    gte: fromStartOfDay,
                    lte: pastEnd
                }
            }
        });
        pastInflows = collections._sum.amount ? d(collections._sum.amount) : zero();

        const expenseSum = await db.expense.aggregate({
            _sum: { amount: true },
            where: {
                expenseDate: {
                    gte: fromStartOfDay,
                    lte: pastEnd
                }
            }
        });
        const vendorPaymentSum = await db.vendorPayment.aggregate({
            _sum: { amount: true },
            where: {
                paymentDate: {
                    gte: fromStartOfDay,
                    lte: pastEnd
                }
            }
        });
        pastOutflows = add(
            expenseSum._sum.amount ? d(expenseSum._sum.amount) : zero(),
            vendorPaymentSum._sum.amount ? d(vendorPaymentSum._sum.amount) : zero()
        );
    }

    // --- FUTURE: PROJECTIONS ---
    if (toEndOfDay >= todayStart) {
        const futureStart = fromStartOfDay > todayStart ? fromStartOfDay : todayStart;

        const expectedIn = await db.invoice.aggregate({
            _sum: { outstandingAmount: true },
            where: {
                outstandingAmount: { gt: 0 },
                dueDate: {
                    gte: futureStart,
                    lte: toEndOfDay
                }
            }
        });
        futureInflows = expectedIn._sum.outstandingAmount ? d(expectedIn._sum.outstandingAmount) : zero();

        const expectedOut = await db.vendorInvoice.aggregate({
            _sum: { outstandingAmount: true },
            where: {
                outstandingAmount: { gt: 0 },
                dueDate: {
                    gte: futureStart,
                    lte: toEndOfDay
                }
            }
        });
        futureOutflows = expectedOut._sum.outstandingAmount ? d(expectedOut._sum.outstandingAmount) : zero();
    }

    const totalInflows = add(pastInflows, futureInflows);
    const totalOutflows = add(pastOutflows, futureOutflows);
    const netCashFlow = sub(totalInflows, totalOutflows);

    // ============================================
    // 5. OPERATIONAL (Follow-ups & Risk)
    // ============================================

    const upcomingFollowups = await db.followUp.findMany({
        where: {
            nextFollowUpOn: {
                not: null,
                gte: fromStartOfDay,
                lte: toEndOfDay,
            },
            invoice: {
                outstandingAmount: { gt: 0 },
            },
        },
        include: {
            invoice: {
                include: { customer: true },
            },
        },
        orderBy: { nextFollowUpOn: 'asc' },
        take: 10,
    });

    const latestByInvoice = new Map<string, typeof upcomingFollowups[0]>()
    for (const fu of upcomingFollowups) {
        if (!latestByInvoice.has(fu.invoiceId)) {
            latestByInvoice.set(fu.invoiceId, fu)
        }
    }
    const upcomingUnique = Array.from(latestByInvoice.values());

    const riskSummary = await getCustomerRiskSummary(orgId);
    const highRiskCustomers = riskSummary.filter((c: any) => c.risk === 'HIGH');

    // ============================================
    // 6. GST INSIGHTS
    // ============================================

    const gstCollectedAgg = await db.invoice.aggregate({
        _sum: { gstAmount: true },
        where: {
            invoiceDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            },
            gstAmount: { not: null }
        }
    });
    const gstCollected = gstCollectedAgg._sum.gstAmount ? d(gstCollectedAgg._sum.gstAmount) : zero();

    const vendorInvoicesGst = await db.vendorInvoice.findMany({
        where: {
            invoiceDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            },
            gstAmount: { not: null }
        },
        select: {
            gstAmount: true,
            isGstEligible: true
        }
    });

    const expensesGst = await db.expense.findMany({
        where: {
            expenseDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            },
            gstAmount: { not: null }
        },
        select: {
            gstAmount: true,
            isGstEligible: true
        }
    });

    let gstPaidClaimable = zero();
    let gstPaidNonClaimable = zero();

    for (const inv of vendorInvoicesGst) {
        const amt = inv.gstAmount ? d(inv.gstAmount) : zero();
        if (inv.isGstEligible) {
            gstPaidClaimable = add(gstPaidClaimable, amt);
        } else {
            gstPaidNonClaimable = add(gstPaidNonClaimable, amt);
        }
    }

    for (const exp of expensesGst) {
        const amt = exp.gstAmount ? d(exp.gstAmount) : zero();
        if (exp.isGstEligible) {
            gstPaidClaimable = add(gstPaidClaimable, amt);
        } else {
            gstPaidNonClaimable = add(gstPaidNonClaimable, amt);
        }
    }

    const netGstPayable = sub(gstCollected, gstPaidClaimable);

    // ============================================
    // 7. GST CASHFLOW INSIGHTS
    // ============================================

    let gstCashBlocked = zero();
    for (const inv of invoices) {
        if (inv.gstAmount && gt(inv.gstAmount, 0) && gt(inv.outstandingAmount, 0)) {
            const totalInvAmount = add(inv.invoiceAmount, inv.gstAmount);
            if (gt(totalInvAmount, 0)) {
                const gstRatio = div(inv.gstAmount, totalInvAmount);
                gstCashBlocked = add(gstCashBlocked, mul(gstRatio, inv.outstandingAmount));
            }
        }
    }

    let gstCreditPending = zero();
    for (const vinv of vendorInvoices) {
        if (gt(vinv.outstandingAmount, 0) && vinv.isGstEligible && vinv.gstAmount && gt(vinv.gstAmount, 0)) {
            gstCreditPending = add(gstCreditPending, vinv.gstAmount);
        }
    }

    return {
        snapshot: {
            totalInvoiced: roundHalfUp2(totalInvoiced).toNumber(),
            totalCollected: roundHalfUp2(totalCollected).toNumber(),
            totalOutstanding: roundHalfUp2(totalOutstanding).toNumber(),
            totalOverdue: roundHalfUp2(totalOverdue).toNumber(),
            overdueCustomersCount
        },
        cashOut: {
            totalCashOut: roundHalfUp2(totalCashOut).toNumber(),
            netCashPosition: roundHalfUp2(netCashPosition).toNumber(),
            vendorPayables: roundHalfUp2(totalVendorOutstanding).toNumber(),
            vendorOverdue: roundHalfUp2(totalVendorOverdue).toNumber()
        },
        cashFlow: {
            pastInflows: roundHalfUp2(pastInflows).toNumber(),
            pastOutflows: roundHalfUp2(pastOutflows).toNumber(),
            futureInflows: roundHalfUp2(futureInflows).toNumber(),
            futureOutflows: roundHalfUp2(futureOutflows).toNumber(),
            totalInflows: roundHalfUp2(totalInflows).toNumber(),
            totalOutflows: roundHalfUp2(totalOutflows).toNumber(),
            net: roundHalfUp2(netCashFlow).toNumber(),
        },
        operational: {
            upcomingFollowups: upcomingUnique,
            highRiskCustomers,
            agingBuckets,
            topDefaulters
        },
        gstStats: {
            gstCollected: roundHalfUp2(gstCollected).toNumber(),
            gstPaidClaimable: roundHalfUp2(gstPaidClaimable).toNumber(),
            gstPaidNonClaimable: roundHalfUp2(gstPaidNonClaimable).toNumber(),
            netGstPayable: roundHalfUp2(netGstPayable).toNumber(),
            gstCashBlocked: roundHalfUp2(gstCashBlocked).toNumber(),
            gstCreditPending: roundHalfUp2(gstCreditPending).toNumber()
        }
    };
}
