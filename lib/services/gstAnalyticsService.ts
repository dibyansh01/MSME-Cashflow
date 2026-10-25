import { getTenantClient } from '@/lib/db/tenant';
import { Prisma } from '@prisma/client';
import {
    zero,
    add,
    roundHalfUp2,
} from '@/lib/money';

export interface DateRange {
    from: Date;
    to: Date;
}

export type Period = 'week' | 'month' | 'year';

export interface GstTrendItem {
    collected: number;
    paidClaimable: number;
    label: string;
}

export interface GstRateMixItem {
    name: string;
    value: number;
}

export interface LeakageItem {
    name: string;
    value: number;
    percentage: number;
}

export interface GstAnalyticsData {
    trendChartData: GstTrendItem[];
    rateMixChartData: GstRateMixItem[];
    leakage: {
        totalLeakage: number;
        byCategory: LeakageItem[];
        byVendor: LeakageItem[];
    };
}

export async function getGstAnalyticsData(range?: DateRange, period: Period = 'month', orgId?: string): Promise<GstAnalyticsData> {
    const db = getTenantClient(orgId);
    const today = new Date();
    const defaultFrom = new Date(today);
    defaultFrom.setMonth(today.getMonth() - 6);

    const from = range?.from || defaultFrom;
    const to = range?.to || today;

    const toEndOfDay = new Date(to);
    toEndOfDay.setHours(23, 59, 59, 999);

    const fromStartOfDay = new Date(from);
    fromStartOfDay.setHours(0, 0, 0, 0);

    // ============================================
    // 1. GST COLLECTED vs PAID TREND
    // ============================================

    const trendData: Record<string, { collected: Prisma.Decimal; paidClaimable: Prisma.Decimal; label: string }> = {};

    const invoices = await db.invoice.findMany({
        where: {
            invoiceDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            },
            gstAmount: { not: null }
        },
        select: {
            invoiceDate: true,
            gstAmount: true
        }
    });

    const vendorInvoices = await db.vendorInvoice.findMany({
        where: {
            invoiceDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            },
            gstAmount: { not: null },
            isGstEligible: true
        },
        select: {
            invoiceDate: true,
            gstAmount: true
        }
    });

    const expenses = await db.expense.findMany({
        where: {
            expenseDate: {
                gte: fromStartOfDay,
                lte: toEndOfDay
            },
            gstAmount: { not: null },
            isGstEligible: true
        },
        select: {
            expenseDate: true,
            gstAmount: true
        }
    });

    const getDateKey = (date: Date, p: Period) => {
        const dObj = new Date(date);
        if (p === 'year') return `${dObj.getFullYear()}`;
        if (p === 'month') return `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}`;

        const day = dObj.getDay();
        const diff = dObj.getDate() - day + (day === 0 ? -6 : 1);
        const monday = new Date(dObj.setDate(diff));
        return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    };

    const getLabel = (key: string, p: Period) => {
        if (p === 'year') return key;
        const [y, m, dNum] = key.split('-').map(Number);
        const date = new Date(y, m - 1, dNum || 1);
        if (p === 'month') return date.toLocaleDateString('default', { month: 'short', year: '2-digit' });
        return `Week of ${date.toLocaleDateString('default', { day: 'numeric', month: 'short' })}`;
    };

    invoices.forEach((inv: any) => {
        const key = getDateKey(inv.invoiceDate, period);
        if (!trendData[key]) trendData[key] = { collected: zero(), paidClaimable: zero(), label: getLabel(key, period) };
        if (inv.gstAmount) {
            trendData[key].collected = add(trendData[key].collected, inv.gstAmount);
        }
    });

    vendorInvoices.forEach((inv: any) => {
        const key = getDateKey(inv.invoiceDate, period);
        if (!trendData[key]) trendData[key] = { collected: zero(), paidClaimable: zero(), label: getLabel(key, period) };
        if (inv.gstAmount) {
            trendData[key].paidClaimable = add(trendData[key].paidClaimable, inv.gstAmount);
        }
    });

    expenses.forEach((exp: any) => {
        const key = getDateKey(exp.expenseDate, period);
        if (!trendData[key]) trendData[key] = { collected: zero(), paidClaimable: zero(), label: getLabel(key, period) };
        if (exp.gstAmount) {
            trendData[key].paidClaimable = add(trendData[key].paidClaimable, exp.gstAmount);
        }
    });

    const trendChartData: GstTrendItem[] = Object.entries(trendData)
        .sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
        .map(([_, val]) => ({
            collected: roundHalfUp2(val.collected).toNumber(),
            paidClaimable: roundHalfUp2(val.paidClaimable).toNumber(),
            label: val.label,
        }));

    // ============================================
    // 2. GST RATE MIX ANALYSIS
    // ============================================

    const mixData: Record<string, Prisma.Decimal> = {};

    const addToMix = (rate: number | null, amount: Prisma.Decimal | null) => {
        if (rate === null || amount === null) return;
        const rKey = `${rate}%`;
        mixData[rKey] = add(mixData[rKey] ?? zero(), amount);
    };

    await Promise.all([
        db.invoice.findMany({
            where: {
                invoiceDate: { gte: fromStartOfDay, lte: toEndOfDay },
                gstRate: { not: null }
            },
            select: { gstRate: true, gstAmount: true }
        }).then((res: any[]) => res.forEach((r: any) => addToMix(r.gstRate, r.gstAmount))),

        db.vendorInvoice.findMany({
            where: {
                invoiceDate: { gte: fromStartOfDay, lte: toEndOfDay },
                gstRate: { not: null }
            },
            select: { gstRate: true, gstAmount: true }
        }).then((res: any[]) => res.forEach((r: any) => addToMix(r.gstRate, r.gstAmount))),

        db.expense.findMany({
            where: {
                expenseDate: { gte: fromStartOfDay, lte: toEndOfDay },
                gstRate: { not: null }
            },
            select: { gstRate: true, gstAmount: true }
        }).then((res: any[]) => res.forEach((r: any) => addToMix(r.gstRate, r.gstAmount))),
    ]);

    const rateMixChartData: GstRateMixItem[] = Object.entries(mixData)
        .map(([name, value]) => ({ name, value: roundHalfUp2(value).toNumber() }))
        .sort((a, b) => parseFloat(b.name) - parseFloat(a.name));

    // ============================================
    // 3. GST LEAKAGE ANALYSIS (Non-Claimable)
    // ============================================

    const expenseLeakage = await db.expense.findMany({
        where: {
            expenseDate: { gte: fromStartOfDay, lte: toEndOfDay },
            isGstEligible: false,
            gstAmount: { gt: 0 }
        },
        include: { category: true }
    });

    const leakageByCategoryMap: Record<string, Prisma.Decimal> = {};
    let totalLeakage = zero();

    expenseLeakage.forEach((exp: any) => {
        const catName = exp.category.name;
        if (exp.gstAmount) {
            leakageByCategoryMap[catName] = add(leakageByCategoryMap[catName] ?? zero(), exp.gstAmount);
            totalLeakage = add(totalLeakage, exp.gstAmount);
        }
    });

    const vendorLeakage = await db.vendorInvoice.findMany({
        where: {
            invoiceDate: { gte: fromStartOfDay, lte: toEndOfDay },
            isGstEligible: false,
            gstAmount: { gt: 0 }
        },
        include: { vendor: true }
    });

    const leakageByVendorMap: Record<string, Prisma.Decimal> = {};

    vendorLeakage.forEach((inv: any) => {
        const vName = inv.vendor.name;
        if (inv.gstAmount) {
            leakageByVendorMap[vName] = add(leakageByVendorMap[vName] ?? zero(), inv.gstAmount);
            totalLeakage = add(totalLeakage, inv.gstAmount);
        }
    });

    const totalLeakageNum = roundHalfUp2(totalLeakage).toNumber();

    const leakageByCategory = Object.entries(leakageByCategoryMap)
        .map(([name, value]) => {
            const valNum = roundHalfUp2(value).toNumber();
            return {
                name,
                value: valNum,
                percentage: totalLeakageNum > 0 ? (valNum / totalLeakageNum) * 100 : 0
            };
        })
        .sort((a, b) => b.value - a.value);

    const leakageByVendor = Object.entries(leakageByVendorMap)
        .map(([name, value]) => {
            const valNum = roundHalfUp2(value).toNumber();
            return {
                name,
                value: valNum,
                percentage: totalLeakageNum > 0 ? (valNum / totalLeakageNum) * 100 : 0
            };
        })
        .sort((a, b) => b.value - a.value);

    return {
        trendChartData,
        rateMixChartData,
        leakage: {
            totalLeakage: totalLeakageNum,
            byCategory: leakageByCategory,
            byVendor: leakageByVendor
        }
    };
}
