/** PX-T1 pilot: render the plan as a one-page A4 PDF (jsPDF, same as the export route). */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { d, div, formatINR, isNegative, lt, zero, type Decimal } from "@/lib/money";
import { formatDateOnly } from "@/lib/utils/date";
import type { PilotPlan } from "./plan";

// The required disclaimer, verbatim from docs/domain/compliance-rules.md.
export const DISCLAIMER =
  "This tool highlights payment deadlines to help you plan. It is not tax, legal or accounting advice. Confirm treatment with your CA.";

/** Built-in PDF fonts have no ₹ glyph, so amounts read "Rs 1,23,457". */
export const rs = (v: Decimal) => `Rs ${formatINR(v, { symbol: false, decimals: 0 })}`;
/** Short lakh form for chart labels: "Rs 12.3 L". */
export const lakh = (v: Decimal) => `${div(v, 100000).toFixed(1)} L`;
const shortDate = (d: Date) => formatDateOnly(d).slice(0, 6);

const RED: [number, number, number] = [200, 40, 40];
const BLUE: [number, number, number] = [37, 99, 235];
const GREY: [number, number, number] = [110, 110, 110];

export function renderPlanPdf(plan: PilotPlan, businessName: string): Uint8Array {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const L = 12;
  const W = 186;

  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(0);
  doc.text(`Weekly Cash Plan - ${businessName}`, L, 15);
  doc
    .setFont("helvetica", "normal")
    .setFontSize(9)
    .setTextColor(...GREY);
  doc.text(`As of ${formatDateOnly(plan.asOf)} · next 13 weeks`, L, 20);

  // Key numbers
  const lowest = plan.weeks.reduce((m, w) => (lt(w.closing, m.closing) ? w : m), plan.weeks[0]);
  const kpis: [string, string, string][] = [
    ["Cash today", rs(plan.bankBalance), ""],
    [
      "Customers owe you",
      rs(plan.totals.receivables),
      `${rs(plan.totals.receivablesOverdue)} overdue`,
    ],
    ["You owe vendors", rs(plan.totals.payables), `${rs(plan.totals.payablesOverdue)} overdue`],
    ["Lowest balance", rs(lowest.closing), `week of ${shortDate(lowest.start)}`],
  ];
  kpis.forEach(([label, value, sub], i) => {
    const x = L + i * (W / 4);
    doc
      .setFontSize(8)
      .setTextColor(...GREY)
      .text(label, x, 28);
    doc.setFont("helvetica", "bold").setFontSize(12);
    const red =
      (i === 0 && isNegative(plan.bankBalance)) || (i === 3 && isNegative(lowest.closing));
    doc.setTextColor(...(red ? RED : ([0, 0, 0] as [number, number, number])));
    doc.text(value, x, 34);
    doc
      .setFont("helvetica", "normal")
      .setFontSize(7.5)
      .setTextColor(...GREY)
      .text(sub, x, 38);
  });

  // Shortfall banner
  let y = 45;
  const sf = plan.shortfall;
  const sfc = plan.shortfallConservative;
  doc.setFontSize(9.5).setFont("helvetica", "bold");
  if (sf) {
    doc
      .setTextColor(...RED)
      .text(
        `Cash runs short in the week of ${formatDateOnly(sf.weekStart)} by ${rs(sf.amount)}. Chase the customers below now.`,
        L,
        y
      );
  } else if (sfc) {
    doc
      .setTextColor(180, 110, 0)
      .text(
        `OK on normal timing, but if customers pay slowly cash runs short in the week of ${formatDateOnly(sfc.weekStart)} by ${rs(sfc.amount)}.`,
        L,
        y
      );
  } else {
    doc
      .setTextColor(20, 130, 60)
      .text("Cash stays above zero for all 13 weeks, even if customers pay slowly.", L, y);
  }
  doc.setFont("helvetica", "normal");

  // 13-week chart: bars = expected closing balance; dots = slow-payment balance
  y = 50;
  const chartH = 42;
  const values = plan.weeks.flatMap((w) => [w.closing, w.closingConservative]);
  const max = values.reduce((m, v) => (lt(m, v) ? v : m), plan.bankBalance);
  const min = values.reduce((m, v) => (lt(v, m) ? v : m), plan.bankBalance);
  const top = isNegative(max) ? zero() : max;
  const bottom = isNegative(min) ? min : zero();
  const span = top.minus(bottom).isZero() ? d(1) : top.minus(bottom);
  // reason: chart geometry only (millimetres on the page); money values are not changed
  const toY = (v: Decimal) => y + div(top.minus(v), span).toNumber() * chartH;
  const zeroY = toY(zero());
  const barW = W / plan.weeks.length;
  doc
    .setDrawColor(180)
    .setLineWidth(0.2)
    .line(L, zeroY, L + W, zeroY);
  plan.weeks.forEach((w, i) => {
    const x = L + i * barW + 1.5;
    const yv = toY(w.closing);
    doc.setFillColor(...(isNegative(w.closing) ? RED : BLUE));
    doc.rect(x, Math.min(yv, zeroY), barW - 3, Math.max(Math.abs(zeroY - yv), 0.3), "F");
    doc.setFillColor(40, 40, 40).circle(x + (barW - 3) / 2, toY(w.closingConservative), 0.8, "F");
    doc
      .setFontSize(6.5)
      .setTextColor(...GREY)
      .text(shortDate(w.start), x, y + chartH + 4);
    doc.setTextColor(...(isNegative(w.closing) ? RED : ([60, 60, 60] as [number, number, number])));
    doc.text(lakh(w.closing), x, y + chartH + 7.5);
  });
  doc.setFontSize(7).setTextColor(...GREY);
  doc.text(
    "Bars: expected closing balance each week (Rs lakh). Dots: if customers pay slowly.",
    L,
    y + chartH + 12
  );

  // Chase list (left) and pay list (right)
  const tableY = y + chartH + 17;
  const half = W / 2 - 2;
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(0);
  doc.text("Chase this week", L, tableY);
  doc.text("Bills to pay (overdue or due in 14 days)", L + half + 4, tableY);
  doc.setFont("helvetica", "normal");

  const tableStyle = {
    theme: "grid" as const,
    styles: { fontSize: 7.5, cellPadding: 1.2 },
    headStyles: {
      fillColor: [241, 245, 249] as [number, number, number],
      textColor: 20,
      fontStyle: "bold" as const,
    },
    margin: { left: L },
  };
  autoTable(doc, {
    ...tableStyle,
    startY: tableY + 2,
    tableWidth: half,
    head: [["Customer", "Overdue", "Oldest", "Total open"]],
    body: plan.chase.length
      ? plan.chase.map((c) => [c.party, rs(c.overdue), `${c.oldestDaysOverdue} d`, rs(c.totalOpen)])
      : [["No overdue invoices", "", "", ""]],
    foot: plan.chaseMore.count
      ? [[`+${plan.chaseMore.count} more customers`, rs(plan.chaseMore.amount), "", ""]]
      : undefined,
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } },
  });
  autoTable(doc, {
    ...tableStyle,
    startY: tableY + 2,
    tableWidth: half,
    margin: { left: L + half + 4 },
    head: [["Vendor", "Bill", "Due", "Amount"]],
    body: plan.pay.length
      ? plan.pay.map((p) => [
          p.party,
          p.ref,
          p.daysOverdue > 0 ? `${p.daysOverdue} d late` : shortDate(p.dueDate),
          rs(p.amount),
        ])
      : [["Nothing due in the next 14 days", "", "", ""]],
    foot: plan.payMore.count
      ? [[`+${plan.payMore.count} more bills`, "", "", rs(plan.payMore.amount)]]
      : undefined,
    columnStyles: { 3: { halign: "right" } },
    didParseCell: (data) => {
      if (
        data.section === "body" &&
        data.column.index === 2 &&
        String(data.cell.raw).endsWith("late")
      ) {
        data.cell.styles.textColor = RED;
      }
    },
  });

  // Assumptions and disclaimer, pinned to the bottom of the page
  let ay = 252;
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(0).text("Assumptions", L, ay);
  doc
    .setFont("helvetica", "normal")
    .setFontSize(7)
    .setTextColor(...GREY);
  const extra =
    !plan.totals.receiptsAfterHorizon.isZero() || !plan.totals.paymentsAfterHorizon.isZero()
      ? [
          `Beyond 13 weeks (not in the chart): ${rs(plan.totals.receiptsAfterHorizon)} to receive, ${rs(plan.totals.paymentsAfterHorizon)} to pay.`,
        ]
      : [];
  for (const line of [...plan.assumptions, ...extra]) {
    ay += 3.6;
    doc.text(`• ${line}`, L, ay, { maxWidth: W });
  }
  doc.setFontSize(6.5).text(DISCLAIMER, L, 290, { maxWidth: W });

  return new Uint8Array(doc.output("arraybuffer"));
}
