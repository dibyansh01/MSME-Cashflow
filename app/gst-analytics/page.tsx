import { requirePagePermission } from '@/lib/auth/guard';

import { Card } from '@/app/components/ui/Card';
import { DashboardFilter } from '@/app/components/ui/DashboardFilter';
import { GstTrendChart } from '@/components/analytics/GstTrendChart';
import { getGstAnalyticsData, Period, GstTrendItem, LeakageItem } from '@/lib/services/gstAnalyticsService';
import Link from 'next/link';
import { ArrowLeft, Calendar } from 'lucide-react';
import { SEMANTIC_STYLES } from '@/lib/constants/colors';

export default async function GstAnalyticsPage({
    searchParams,
}: {
    searchParams: Promise<{ from?: string; to?: string; period?: string }>
}) {
    const auth = await requirePagePermission('gst:view')

    const resolvedSearchParams = await searchParams;

    // Parse Period
    const period = (resolvedSearchParams.period || 'month') as Period;

    // Parse Date Range
    let range = undefined;
    if (resolvedSearchParams.from && resolvedSearchParams.to) {
        range = {
            from: new Date(resolvedSearchParams.from),
            to: new Date(resolvedSearchParams.to)
        };
    }

    const orgId = auth.session.user.organizationId;
    const data = await getGstAnalyticsData(range, period, orgId);

    return (
        <div className="p-6 space-y-8 max-w-7xl mx-auto animate-fade-in pb-20">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                        <Link href="/dashboard" className="hover:text-primary transition-colors">
                            <ArrowLeft className="h-4 w-4" />
                        </Link>
                        <span className="text-sm">Back to Dashboard</span>
                    </div>
                    <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">
                        GST Trends & Insights
                    </h1>
                    <p className="text-muted-foreground mt-1">
                        GST on sales and purchases over time
                    </p>
                </div>

                {/* Simple Filters (For Prototype/Phase 1) - Can be enhanced to full DatePicker later if needed */}
                <div className="flex items-center gap-4">
                    {/* Date Range Picker */}
                    <DashboardFilter resetPath="/gst-analytics" />
                </div>
            </div>

            {/* 1. TREND ANALYSIS */}
            <Card
                title="GST on Sales vs Purchases"
                tooltip="Compare GST on your sales with GST on purchases you marked as eligible. Estimates only; confirm GST dues with your CA."
            >
                <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className={`p-4 rounded-xl ${SEMANTIC_STYLES.info.wrapper}`}>
                        <p className="text-sm font-medium mb-1 !text-blue-900 dark:!text-blue-200">GST on sales</p>
                        <p className="text-2xl font-bold !text-blue-700 dark:!text-blue-300">
                            ₹{data.trendChartData.reduce((acc: number, curr: GstTrendItem) => acc + curr.collected, 0).toLocaleString()}
                        </p>
                    </div>
                    <div className={`p-4 rounded-xl ${SEMANTIC_STYLES.success.wrapper}`}>
                        <p className="text-sm font-medium mb-1 !text-green-900 dark:!text-green-200">GST on purchases marked eligible</p>
                        <p className="text-2xl font-bold !text-green-700 dark:!text-green-300">
                            ₹{data.trendChartData.reduce((acc: number, curr: GstTrendItem) => acc + curr.paidClaimable, 0).toLocaleString()}
                        </p>
                    </div>
                </div>
                <GstTrendChart data={data.trendChartData} />
            </Card>

            {/* 2. GST NOT MARKED ELIGIBLE (one line, plan item A2) */}
            <Card
                title="GST Not Marked Eligible"
                tooltip="GST on purchases and expenses that you did not mark as GST eligible, in this period. Whether GST can be claimed depends on GST rules; check with your CA."
            >
                <p className="text-sm text-muted-foreground">
                    <span className="text-lg font-semibold text-foreground">₹{data.leakage.totalLeakage.toLocaleString()}</span>{' '}
                    of GST in this period is on bills you didn&apos;t mark as eligible.
                </p>
                {data.leakage.totalLeakage > 0 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                        {([['Categories', data.leakage.byCategory], ['Vendors', data.leakage.byVendor]] as const)
                            .filter(([, items]) => items.length > 0)
                            .map(([label, items]) => `${label}: ${items.slice(0, 2).map((i: LeakageItem) => `${i.name} ₹${i.value.toLocaleString()}`).join(', ')}`)
                            .join(' · ')}
                    </p>
                )}
            </Card>

        </div>
    );
}
