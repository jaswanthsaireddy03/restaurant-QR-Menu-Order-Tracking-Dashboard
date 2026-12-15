import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { OrderReportResponse } from "@/lib/report-types";
import { formatPrefixedOrderNumber, type BackendOrderDto } from "@/types/order";
import { formatISTDateShort, formatOrderTimestampIST } from "@/lib/date-utils";

function fmtRs(amount: number): string {
  return `Rs. ${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function fmtType(type: BackendOrderDto["order_type"]): string {
  if (type === "dine_in") return "Dine In";
  if (type === "take_away") return "Take Away";
  return "Delivery";
}

function getPrefixedId(order: BackendOrderDto): string {
  return formatPrefixedOrderNumber(
    order.display_order_number || order.daily_order_number,
    order.order_type,
    order.order_number
  );
}

export function exportReportToPdf(report: OrderReportResponse): void {
  const { period, filters, summary, dailyBreakdown, paymentBreakdown, itemSalesBreakdown, orders } =
    report;

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const modeTitle =
    period.mode === "daily"
      ? "Daily Order & Sales Report"
      : period.mode === "monthly"
        ? "Monthly Order & Sales Report"
        : "Custom Order & Sales Report";

  const periodText =
    period.startDate === period.endDate
      ? formatISTDateShort(period.startDate)
      : `${formatISTDateShort(period.startDate)} to ${formatISTDateShort(period.endDate)}`;

  // ── Page 1: Branding & Executive Summary (Portrait) ───────────────────────
  doc.setFillColor(31, 26, 23);
  doc.rect(0, 0, 210, 34, "F");

  doc.setTextColor(244, 180, 26);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("QREATS · DINE DEVINE", 14, 14);

  doc.setTextColor(251, 243, 231);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(modeTitle, 14, 22);

  doc.setFontSize(8.5);
  doc.setTextColor(200, 190, 180);
  doc.text(`Period: ${periodText}`, 14, 28);
  doc.text(`Generated (IST): ${period.generatedAtIST}`, 196, 28, { align: "right" });

  let cursorY = 42;

  // Applied Filters Strip
  doc.setTextColor(60, 60, 60);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const filterSummary = `Filters: Type = ${filters.orderType} | Status = ${filters.orderStatus} | Payment = ${filters.paymentStatus} | Method = ${filters.paymentMethod}${filters.search ? ` | Search = "${filters.search}"` : ""}`;
  doc.text(filterSummary, 14, cursorY);
  cursorY += 6;

  // Executive KPI Summary Table
  autoTable(doc, {
    startY: cursorY,
    head: [["Executive Summary", "Value", "Revenue & Payment Metrics", "Amount / Value"]],
    body: [
      ["Total Orders", String(summary.totalOrders), "Total Sales Revenue (Excl. Cancelled)", fmtRs(summary.totalRevenue)],
      ["Completed Orders", String(summary.completedOrders), "Paid Revenue", fmtRs(summary.paidRevenue)],
      ["Pending / Active Orders", String(summary.pendingOrders), "Unpaid Amount", fmtRs(summary.unpaidAmount)],
      ["Cancelled Orders", String(summary.cancelledOrders), "Average Order Value (AOV)", fmtRs(summary.averageOrderValue)],
      ["Paid Orders", String(summary.paidOrders), "Average Daily Revenue", fmtRs(summary.averageDailyRevenue)],
      [
        "Unpaid Orders",
        String(summary.unpaidOrders),
        "Best Performing Day",
        summary.bestPerformingDay
          ? `${formatISTDateShort(summary.bestPerformingDay.date)} (${fmtRs(summary.bestPerformingDay.revenue)})`
          : "—",
      ],
    ],
    theme: "grid",
    headStyles: { fillColor: [31, 26, 23], textColor: [244, 180, 26], fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 30, 30] },
    columnStyles: {
      1: { halign: "right", fontStyle: "bold" },
      3: { halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14 },
  });

  cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Order Type Summary
  autoTable(doc, {
    startY: cursorY,
    head: [["Order Type", "Orders", "Share", "Sales Revenue (Excl. Cancelled)"]],
    body: [
      [
        "Dine In",
        String(summary.dineInOrders),
        summary.totalOrders > 0 ? `${Math.round((summary.dineInOrders / summary.totalOrders) * 100)}%` : "0%",
        fmtRs(summary.dineInRevenue),
      ],
      [
        "Take Away",
        String(summary.takeAwayOrders),
        summary.totalOrders > 0 ? `${Math.round((summary.takeAwayOrders / summary.totalOrders) * 100)}%` : "0%",
        fmtRs(summary.takeAwayRevenue),
      ],
      [
        "Delivery",
        String(summary.deliveryOrders),
        summary.totalOrders > 0 ? `${Math.round((summary.deliveryOrders / summary.totalOrders) * 100)}%` : "0%",
        fmtRs(summary.deliveryRevenue),
      ],
    ],
    theme: "striped",
    headStyles: { fillColor: [42, 36, 32], textColor: [251, 243, 231], fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: {
      1: { halign: "right" },
      2: { halign: "right" },
      3: { halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14 },
  });

  cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Payment Summary on Page 1
  if (paymentBreakdown.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      head: [["Payment Method", "Orders", "Paid", "Unpaid", "Cancelled", "Paid Amount", "Unpaid Amount", "Sales Value"]],
      body: paymentBreakdown.map((p) => [
        p.method,
        String(p.orderCount),
        String(p.paidCount),
        String(p.unpaidCount),
        String(p.cancelledCount),
        fmtRs(p.paidAmount),
        fmtRs(p.unpaidAmount),
        fmtRs(p.totalAmount),
      ]),
      theme: "striped",
      headStyles: { fillColor: [42, 36, 32], textColor: [251, 243, 231], fontStyle: "bold", fontSize: 8.5 },
      bodyStyles: { fontSize: 8 },
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right", fontStyle: "bold" },
      },
      margin: { left: 14, right: 14 },
    });
  }

  // ── Following Pages: Detailed Order Register (Landscape A4) ───────────────
  doc.addPage("a4", "landscape");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(31, 26, 23);
  doc.text(`Detailed Order Register (${orders.length} Orders) — ${periodText}`, 14, 16);

  autoTable(doc, {
    startY: 22,
    showHead: "everyPage",
    rowPageBreak: "avoid",
    head: [
      [
        "Display #",
        "Internal ID",
        "Type",
        "Status",
        "Customer & Contact",
        "Table / Address",
        "Ordered (IST)",
        "Completed (IST)",
        "Items & Qty",
        "Sub / Disc / Tax / Del",
        "Grand Total",
        "Payment",
        "Notes / Sync",
      ],
    ],
    body:
      orders.length > 0
        ? orders.map((o) => {
            const loc =
              o.order_type === "dine_in"
                ? o.table_number
                  ? `Tbl ${o.table_number}`
                  : "—"
                : o.order_type === "delivery"
                  ? [o.delivery_address, o.delivery_pincode].filter(Boolean).join(", ") || "—"
                  : "Counter";
            const itemsText = (o.items ?? [])
              .map(
                (i) =>
                  `${i.quantity}x ${i.item_name}${i.customizations ? ` (${i.customizations})` : ""} (${fmtRs(i.subtotal)})`
              )
              .join("\n");
            const breakdownText = `${fmtRs(o.subtotal)} / -${fmtRs(o.discount)} / ${fmtRs(o.tax)} / ${fmtRs(o.delivery_charges)}`;
            const notesSync = [
              o.special_instructions ? `Note: ${o.special_instructions}` : "",
              `Sync: ${o.sheets_sync_status}`,
            ]
              .filter(Boolean)
              .join("\n");

            return [
              `#${getPrefixedId(o)}`,
              o.order_number,
              fmtType(o.order_type),
              o.order_status,
              [o.customer_name, o.customer_phone].filter(Boolean).join("\n"),
              loc,
              formatOrderTimestampIST({ iso: o.created_at, date: o.order_date, time: o.order_time }),
              formatOrderTimestampIST({
                iso: o.completed_at,
                date: o.completed_date,
                time: o.completed_time,
              }),
              itemsText || `${o.total_item_count} item(s)`,
              breakdownText,
              fmtRs(o.grand_total),
              `${o.payment_method}\n${o.payment_status}`,
              notesSync,
            ];
          })
        : [["—", "No orders match the selected filters", "", "", "", "", "", "", "", "", "", "", ""]],
    theme: "grid",
    headStyles: {
      fillColor: [31, 26, 23],
      textColor: [244, 180, 26],
      fontStyle: "bold",
      fontSize: 7,
      cellPadding: 1.3,
      halign: "left",
    },
    bodyStyles: {
      fontSize: 6.8,
      textColor: [25, 25, 25],
      cellPadding: 1.3,
      overflow: "linebreak",
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 16, fontStyle: "bold" },
      1: { cellWidth: 17 },
      2: { cellWidth: 16 },
      3: { cellWidth: 17 },
      4: { cellWidth: 26 },
      5: { cellWidth: 26 },
      6: { cellWidth: 23 },
      7: { cellWidth: 23 },
      8: { cellWidth: 34 },
      9: { cellWidth: 25 },
      10: { cellWidth: 18, halign: "right", fontStyle: "bold" },
      11: { cellWidth: 17 },
      12: { cellWidth: 19 },
    },
    margin: { left: 10, right: 10, top: 18, bottom: 14 },
  });

  // ── Additional Pages: Daily, Payment & Item-wise Breakdowns ───────────────
  doc.addPage("a4", "landscape");
  let nextY = 16;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(31, 26, 23);
  doc.text(`Daily Breakdown — ${periodText}`, 14, nextY);

  autoTable(doc, {
    startY: nextY + 4,
    showHead: "everyPage",
    rowPageBreak: "avoid",
    head: [
      [
        "Date",
        "Total",
        "Dine In",
        "Take Away",
        "Delivery",
        "Completed",
        "Pending",
        "Cancelled",
        "Dine In Rev",
        "Take Away Rev",
        "Delivery Rev",
        "Total Revenue",
        "Paid",
        "Unpaid",
      ],
    ],
    body:
      dailyBreakdown.length > 0
        ? dailyBreakdown.map((d) => [
            formatISTDateShort(d.date),
            String(d.totalOrders),
            String(d.dineInOrders),
            String(d.takeAwayOrders),
            String(d.deliveryOrders),
            String(d.completedOrders),
            String(d.pendingOrders),
            String(d.cancelledOrders),
            fmtRs(d.dineInRevenue),
            fmtRs(d.takeAwayRevenue),
            fmtRs(d.deliveryRevenue),
            fmtRs(d.revenue),
            fmtRs(d.paidAmount),
            fmtRs(d.unpaidAmount),
          ])
        : [["No daily records", "0", "0", "0", "0", "0", "0", "0", "Rs. 0", "Rs. 0", "Rs. 0", "Rs. 0", "Rs. 0", "Rs. 0"]],
    theme: "grid",
    headStyles: { fillColor: [31, 26, 23], textColor: [244, 180, 26], fontStyle: "bold", fontSize: 7, cellPadding: 1.4 },
    bodyStyles: { fontSize: 7, cellPadding: 1.4 },
    margin: { left: 10, right: 10, bottom: 14 },
  });

  nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  if (nextY > 155) {
    doc.addPage("a4", "landscape");
    nextY = 16;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`Item-wise Sales Breakdown (${itemSalesBreakdown.length} Items)`, 14, nextY);

  autoTable(doc, {
    startY: nextY + 4,
    showHead: "everyPage",
    rowPageBreak: "avoid",
    head: [["Rank", "Item Name", "Total Quantity Sold", "Orders Appearing In", "Avg Unit Price", "Total Revenue"]],
    body:
      itemSalesBreakdown.length > 0
        ? itemSalesBreakdown.map((item) => [
            String(item.rank),
            item.itemName,
            String(item.totalQuantity),
            String(item.orderCount),
            fmtRs(item.averagePrice),
            fmtRs(item.totalRevenue),
          ])
        : [["—", "No item sales in selected period", "0", "0", "Rs. 0", "Rs. 0"]],
    theme: "grid",
    headStyles: { fillColor: [31, 26, 23], textColor: [244, 180, 26], fontStyle: "bold", fontSize: 8.5 },
    bodyStyles: { fontSize: 8 },
    columnStyles: {
      0: { halign: "center", cellWidth: 16 },
      2: { halign: "right" },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14, bottom: 14 },
  });

  // Page Numbers on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(
      `Qreats · Dine Devine | ${modeTitle} (${periodText})`,
      14,
      pageHeight - 6
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - 14, pageHeight - 6, {
      align: "right",
    });
  }

  doc.save(`qreats-${period.mode}-report-${period.label.replace(/\s+/g, "_")}.pdf`);
}
