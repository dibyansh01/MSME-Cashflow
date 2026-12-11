/**
 * Splits a reporting period at the start of today (P2-T1, moved from dashboardService):
 * the part before today is reported from actual payments, the part from today on from
 * bills falling due. Pure; the caller passes `todayStart`.
 */
export type Range = { from: Date; to: Date };

export function splitAtToday(
  period: Range,
  todayStart: Date
): { past: Range | null; future: Range | null } {
  const past =
    period.from < todayStart
      ? {
          from: period.from,
          to: period.to < todayStart ? period.to : new Date(todayStart.getTime() - 1),
        }
      : null;
  const future =
    period.to >= todayStart
      ? { from: period.from > todayStart ? period.from : todayStart, to: period.to }
      : null;
  return { past, future };
}
