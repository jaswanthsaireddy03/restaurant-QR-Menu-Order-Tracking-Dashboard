import ExcelJS from "exceljs";
import type { OrderReportResponse } from "@/lib/report-types";
import { formatPrefixedOrderNumber, type BackendOrderDto } from "@/types/order";
import { formatISTDateShort, formatOrderTimestampIST } from "@/lib/date-utils";

const CURRENCY_FORMAT = "₹#,##0.00";
const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1F1A17" },
};
const SECTION_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF2A2420" },
};
const ZEBRA_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF8FAFC" },
};
const TOTALS_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFEF3C7" },
};
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFD1D5DB" } },
  left: { style: "thin", color: { argb: "FFD1D5DB" } },
  bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
  right: { style: "thin", color: { argb: "FFD1D5DB" } },
};

function formatOrderTypeLabel(type: BackendOrderDto["order_type"]): string {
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

function columnLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function styleTableSheet(
  ws: ExcelJS.Worksheet,
  headers: string[],
  currencyCols: Set<number>,
  centerCols: Set<number>,
  wrapCols: Set<number>,
  hasTotalsRow = false
) {
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFBF3E7" }, size: 11 };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = THIN_BORDER;
  });

  const lastRow = ws.rowCount;
  if (lastRow > 1) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: {
        row: hasTotalsRow ? Math.max(1, lastRow - 1) : lastRow,
        column: headers.length,
      },
    };
  }

  for (let r = 2; r <= lastRow; r++) {
    const row = ws.getRow(r);
    const isTotal = hasTotalsRow && r === lastRow;
    const isZebra = !isTotal && r % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.border = THIN_BORDER;
      if (isTotal) {
        cell.font = { bold: true, color: { argb: "FF1F1A17" }, size: 11 };
        cell.fill = TOTALS_FILL;
      } else {
        cell.font = { color: { argb: "FF111827" }, size: 10 };
        if (isZebra) cell.fill = ZEBRA_FILL;
      }

      const horizontal: ExcelJS.Alignment["horizontal"] = currencyCols.has(colNumber)
        ? "right"
        : centerCols.has(colNumber)
          ? "center"
          : "left";
      cell.alignment = {
        vertical: "middle",
        horizontal,
        wrapText: wrapCols.has(colNumber),
      };
      if (currencyCols.has(colNumber) && typeof cell.value === "number") {
        cell.numFmt = CURRENCY_FORMAT;
      }
    });
  }

  // Auto-fit columns cleanly with generous padding and capped width so wrapText works well
  for (let c = 1; c <= headers.length; c++) {
    const headerLen = headers[c - 1].length;
    let maxLen = headerLen;
    const limitRows = Math.min(lastRow, 300);
    for (let r = 2; r <= limitRows; r++) {
      const val = ws.getRow(r).getCell(c).value;
      const text = val === null || val === undefined ? "" : String(val);
      const firstLineLen = text.split("\n")[0]?.length ?? 0;
      if (firstLineLen > maxLen) maxLen = firstLineLen;
    }
    const maxAllowed = wrapCols.has(c) ? 42 : 34;
    const minAllowed = Math.max(12, headerLen + 3);
    ws.getColumn(c).width = Math.min(maxAllowed, Math.max(minAllowed, maxLen + 4));
  }
}

export async function exportReportToExcel(report: OrderReportResponse): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Qreats — Dine Devine";
  wb.created = new Date();

  const { period, filters, summary, dailyBreakdown, paymentBreakdown, itemSalesBreakdown, orders } =
    report;

  // 1. Report Summary Worksheet
  const wsSummary = wb.addWorksheet("Report Summary");
  wsSummary.columns = [
    { header: "Metric", key: "metric", width: 34 },
    { header: "Value", key: "value", width: 28 },
    { header: "Notes", key: "notes", width: 40 },
  ];

  const titleRow = wsSummary.getRow(1);
  titleRow.values = ["Qreats — Restaurant Sales & Order Report", "", ""];
  wsSummary.mergeCells("A1:C1");
  titleRow.height = 32;
  titleRow.getCell(1).font = { bold: true, size: 14, color: { argb: "FFF4B41A" } };
  titleRow.getCell(1).fill = HEADER_FILL;
  titleRow.getCell(1).alignment = { vertical: "middle", horizontal: "left" };

  const addSummarySection = (title: string, rows: Array<[string, string | number, string?, boolean?]>) => {
    const secRow = wsSummary.addRow([title, "", ""]);
    wsSummary.mergeCells(`A${secRow.number}:C${secRow.number}`);
    secRow.height = 24;
    secRow.getCell(1).font = { bold: true, size: 11, color: { argb: "FFFBF3E7" } };
    secRow.getCell(1).fill = SECTION_FILL;
    secRow.getCell(1).alignment = { vertical: "middle", horizontal: "left" };

    for (const [metric, value, notes = "", isCurrency = false] of rows) {
      const r = wsSummary.addRow([metric, value, notes]);
      r.eachCell({ includeEmpty: true }, (cell, idx) => {
        cell.border = THIN_BORDER;
        cell.font = { bold: idx === 1, size: 10, color: { argb: "FF111827" } };
        cell.alignment = {
          vertical: "middle",
          horizontal: idx === 2 && typeof value === "number" ? "right" : "left",
          wrapText: true,
        };
        if (isCurrency && idx === 2 && typeof value === "number") {
          cell.numFmt = CURRENCY_FORMAT;
        }
      });
    }
  };

  const modeLabel =
    period.mode === "daily"
      ? "Daily Report"
      : period.mode === "monthly"
        ? "Monthly Report"
        : "Custom Report";

  addSummarySection("Report Metadata & Applied Filters", [
    ["Report Type", modeLabel, ""],
    ["Reporting Period", `${formatISTDateShort(period.startDate)} to ${formatISTDateShort(period.endDate)}`, period.label],
    ["Generated At (IST)", period.generatedAtIST, "Timezone: Asia/Kolkata"],
    ["Order Type Filter", filters.orderType === "all" ? "All Types" : filters.orderType, ""],
    ["Order Status Filter", filters.orderStatus, ""],
    ["Payment Status Filter", filters.paymentStatus, ""],
    ["Payment Method Filter", filters.paymentMethod, ""],
    ["Search Query", filters.search || "None", ""],
  ]);

  addSummarySection("Key Order & Revenue Statistics", [
    ["Total Orders", summary.totalOrders, "Completed + Pending + Cancelled"],
    ["Completed Orders", summary.completedOrders, ""],
    ["Pending / Active Orders", summary.pendingOrders, "New, Accepted, Preparing, Ready, Out for Delivery"],
    ["Cancelled Orders", summary.cancelledOrders, "Excluded from sales revenue"],
    ["Paid Orders (Non-Cancelled)", summary.paidOrders, ""],
    ["Unpaid Orders (Non-Cancelled)", summary.unpaidOrders, ""],
    ["Total Sales Revenue", summary.totalRevenue, "Excludes Cancelled orders", true],
    ["Paid Revenue", summary.paidRevenue, "Collected payments", true],
    ["Unpaid Amount", summary.unpaidAmount, "Pending / failed payments on non-cancelled orders", true],
    ["Average Order Value (AOV)", summary.averageOrderValue, "Total Revenue / Non-Cancelled Orders", true],
    ["Average Daily Revenue", summary.averageDailyRevenue, "Across active days in period", true],
    [
      "Best Performing Day",
      summary.bestPerformingDay
        ? `${formatISTDateShort(summary.bestPerformingDay.date)} (${summary.bestPerformingDay.orders} orders)`
        : "—",
      summary.bestPerformingDay ? `Revenue: ₹${summary.bestPerformingDay.revenue.toLocaleString("en-IN")}` : "",
    ],
  ]);

  addSummarySection("Order Type Breakdown", [
    ["Dine In Orders", summary.dineInOrders, ""],
    ["Dine In Revenue", summary.dineInRevenue, "Excludes Cancelled orders", true],
    ["Take Away Orders", summary.takeAwayOrders, ""],
    ["Take Away Revenue", summary.takeAwayRevenue, "Excludes Cancelled orders", true],
    ["Delivery Orders", summary.deliveryOrders, ""],
    ["Delivery Revenue", summary.deliveryRevenue, "Excludes Cancelled orders", true],
  ]);

  if (paymentBreakdown.length > 0) {
    addSummarySection(
      "Payment Method Breakdown",
      paymentBreakdown.map((p) => [
        p.method,
        p.totalAmount,
        `${p.orderCount} orders (${p.paidCount} paid, ${p.unpaidCount} unpaid, ${p.cancelledCount} cancelled)`,
        true,
      ])
    );
  }

  // 2. Order Register Worksheet (ALL order-level DB fields)
  const wsOrders = wb.addWorksheet("Order Register");
  const orderHeaders = [
    "Internal Order UUID",
    "Display Order Number",
    "Internal Order Reference",
    "Daily Sequence Number",
    "Idempotency Key",
    "Order Type",
    "Order Status",
    "Customer Name",
    "Customer Phone",
    "Table Number",
    "Delivery Address",
    "Delivery Pincode",
    "Order Date (IST)",
    "Order Time (IST)",
    "Ordered Timestamp (IST)",
    "Completion Date (IST)",
    "Completion Time (IST)",
    "Completed Timestamp (IST)",
    "Completed At (UTC ISO)",
    "First Completed At (UTC ISO)",
    "Reopened At (UTC ISO)",
    "Reopen Count",
    "Created At (UTC ISO)",
    "Updated At (UTC ISO)",
    "Total Item Count",
    "Order Items Summary",
    "Item Names",
    "Item Customizations",
    "Item Quantities",
    "Individual Item Unit Prices",
    "Individual Item Subtotals",
    "Special Instructions",
    "Subtotal (₹)",
    "Discount (₹)",
    "Tax (₹)",
    "Delivery Charges (₹)",
    "Grand Total (₹)",
    "Payment Method",
    "Payment Status",
    "Sheets Tab",
    "Sheets Sync Status",
    "Sheets Sync Attempts",
    "Sheets Last Error",
    "Sheets Synced At",
  ];
  wsOrders.addRow(orderHeaders);

  for (const o of orders) {
    const items = o.items ?? [];
    const itemsSummary = items
      .map(
        (i) =>
          `${i.quantity}x ${i.item_name}${i.customizations ? ` (${i.customizations})` : ""} (₹${i.subtotal})`
      )
      .join("; ");
    const itemNames = items.map((i) => i.item_name).join(", ");
    const itemCustomizations = items
      .map((i) => i.customizations || "")
      .filter(Boolean)
      .join("; ");
    const itemQtys = items.map((i) => i.quantity).join(", ");
    const itemPrices = items.map((i) => `₹${i.unit_price}`).join(", ");
    const itemSubtotals = items.map((i) => `₹${i.subtotal}`).join(", ");

    wsOrders.addRow([
      o.id,
      getPrefixedId(o),
      o.order_number,
      o.daily_order_number || "",
      o.idempotency_key || "",
      formatOrderTypeLabel(o.order_type),
      o.order_status,
      o.customer_name,
      o.customer_phone || "",
      o.table_number || "",
      o.delivery_address || "",
      o.delivery_pincode || "",
      o.order_date,
      o.order_time,
      formatOrderTimestampIST({ iso: o.created_at, date: o.order_date, time: o.order_time }),
      o.completed_date || "",
      o.completed_time || "",
      formatOrderTimestampIST({
        iso: o.completed_at,
        date: o.completed_date,
        time: o.completed_time,
      }),
      o.completed_at || "",
      o.first_completed_at || "",
      o.reopened_at || "",
      o.reopen_count ?? 0,
      o.created_at,
      o.updated_at,
      o.total_item_count,
      itemsSummary,
      itemNames,
      itemCustomizations,
      itemQtys,
      itemPrices,
      itemSubtotals,
      o.special_instructions || "",
      o.subtotal,
      o.discount,
      o.tax,
      o.delivery_charges,
      o.grand_total,
      o.payment_method,
      o.payment_status,
      o.sheets_tab || "",
      o.sheets_sync_status,
      o.sheets_sync_attempts,
      o.sheets_last_error || "",
      o.sheets_synced_at || "",
    ]);
  }
  styleTableSheet(
    wsOrders,
    orderHeaders,
    new Set([33, 34, 35, 36, 37]),
    new Set([2, 3, 4, 6, 7, 10, 12, 13, 14, 16, 17, 22, 25, 38, 39, 41, 42]),
    new Set([11, 26, 27, 28, 32, 43])
  );

  // 3. Order Items Worksheet (one row per item)
  const wsItems = wb.addWorksheet("Order Items");
  const itemHeaders = [
    "Order Item ID",
    "Internal Order UUID",
    "Display Order Number",
    "Internal Order Reference",
    "Order Type",
    "Order Status",
    "Order Date (IST)",
    "Completion Date (IST)",
    "Customer Name",
    "Menu Item ID",
    "Item Name",
    "Customizations / Add-ons",
    "Quantity",
    "Unit Price (₹)",
    "Item Subtotal (₹)",
    "Order Payment Method",
    "Order Payment Status",
    "Special Instructions",
  ];
  wsItems.addRow(itemHeaders);

  for (const o of orders) {
    const prefixed = getPrefixedId(o);
    for (const item of o.items ?? []) {
      wsItems.addRow([
        item.id,
        o.id,
        prefixed,
        o.order_number,
        formatOrderTypeLabel(o.order_type),
        o.order_status,
        o.order_date,
        o.completed_date || "",
        o.customer_name,
        item.menu_item_id || "",
        item.item_name,
        item.customizations || "",
        item.quantity,
        item.unit_price,
        item.subtotal,
        o.payment_method,
        o.payment_status,
        o.special_instructions || "",
      ]);
    }
  }
  styleTableSheet(
    wsItems,
    itemHeaders,
    new Set([14, 15]),
    new Set([3, 4, 5, 6, 7, 8, 13, 16, 17]),
    new Set([9, 11, 12, 18])
  );

  // 4. Daily Breakdown Worksheet
  const wsDaily = wb.addWorksheet("Daily Breakdown");
  const dailyHeaders = [
    "Date (IST)",
    "Readable Date",
    "Total Orders",
    "Dine In Orders",
    "Take Away Orders",
    "Delivery Orders",
    "Completed",
    "Pending",
    "Cancelled",
    "Dine In Revenue (₹)",
    "Take Away Revenue (₹)",
    "Delivery Revenue (₹)",
    "Total Revenue (₹)",
    "Paid Amount (₹)",
    "Unpaid Amount (₹)",
  ];
  wsDaily.addRow(dailyHeaders);
  for (const d of dailyBreakdown) {
    wsDaily.addRow([
      d.date,
      formatISTDateShort(d.date),
      d.totalOrders,
      d.dineInOrders,
      d.takeAwayOrders,
      d.deliveryOrders,
      d.completedOrders,
      d.pendingOrders,
      d.cancelledOrders,
      d.dineInRevenue,
      d.takeAwayRevenue,
      d.deliveryRevenue,
      d.revenue,
      d.paidAmount,
      d.unpaidAmount,
    ]);
  }
  if (dailyBreakdown.length > 0) {
    wsDaily.addRow([
      "TOTAL",
      "",
      dailyBreakdown.reduce((s, d) => s + d.totalOrders, 0),
      dailyBreakdown.reduce((s, d) => s + d.dineInOrders, 0),
      dailyBreakdown.reduce((s, d) => s + d.takeAwayOrders, 0),
      dailyBreakdown.reduce((s, d) => s + d.deliveryOrders, 0),
      dailyBreakdown.reduce((s, d) => s + d.completedOrders, 0),
      dailyBreakdown.reduce((s, d) => s + d.pendingOrders, 0),
      dailyBreakdown.reduce((s, d) => s + d.cancelledOrders, 0),
      dailyBreakdown.reduce((s, d) => s + d.dineInRevenue, 0),
      dailyBreakdown.reduce((s, d) => s + d.takeAwayRevenue, 0),
      dailyBreakdown.reduce((s, d) => s + d.deliveryRevenue, 0),
      dailyBreakdown.reduce((s, d) => s + d.revenue, 0),
      dailyBreakdown.reduce((s, d) => s + d.paidAmount, 0),
      dailyBreakdown.reduce((s, d) => s + d.unpaidAmount, 0),
    ]);
  }
  styleTableSheet(
    wsDaily,
    dailyHeaders,
    new Set([10, 11, 12, 13, 14, 15]),
    new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    new Set([]),
    dailyBreakdown.length > 0
  );

  // 5. Payment Breakdown Worksheet
  const wsPay = wb.addWorksheet("Payment Breakdown");
  const payHeaders = [
    "Payment Method",
    "Total Orders",
    "Paid Orders",
    "Unpaid Orders",
    "Cancelled Orders",
    "Paid Amount (₹)",
    "Unpaid Amount (₹)",
    "Total Sales Value (₹)",
  ];
  wsPay.addRow(payHeaders);
  for (const p of paymentBreakdown) {
    wsPay.addRow([
      p.method,
      p.orderCount,
      p.paidCount,
      p.unpaidCount,
      p.cancelledCount,
      p.paidAmount,
      p.unpaidAmount,
      p.totalAmount,
    ]);
  }
  if (paymentBreakdown.length > 0) {
    wsPay.addRow([
      "TOTAL",
      paymentBreakdown.reduce((s, p) => s + p.orderCount, 0),
      paymentBreakdown.reduce((s, p) => s + p.paidCount, 0),
      paymentBreakdown.reduce((s, p) => s + p.unpaidCount, 0),
      paymentBreakdown.reduce((s, p) => s + p.cancelledCount, 0),
      paymentBreakdown.reduce((s, p) => s + p.paidAmount, 0),
      paymentBreakdown.reduce((s, p) => s + p.unpaidAmount, 0),
      paymentBreakdown.reduce((s, p) => s + p.totalAmount, 0),
    ]);
  }
  styleTableSheet(
    wsPay,
    payHeaders,
    new Set([6, 7, 8]),
    new Set([1, 2, 3, 4, 5]),
    new Set([]),
    paymentBreakdown.length > 0
  );

  // 6. Item Sales Breakdown Worksheet
  const wsSales = wb.addWorksheet("Item Sales Breakdown");
  const salesHeaders = [
    "Rank",
    "Item Name",
    "Total Quantity Sold",
    "Orders Appearing In",
    "Average Price (₹)",
    "Total Revenue (₹)",
  ];
  wsSales.addRow(salesHeaders);
  for (const item of itemSalesBreakdown) {
    wsSales.addRow([
      item.rank,
      item.itemName,
      item.totalQuantity,
      item.orderCount,
      item.averagePrice,
      item.totalRevenue,
    ]);
  }
  if (itemSalesBreakdown.length > 0) {
    wsSales.addRow([
      "",
      "TOTAL",
      itemSalesBreakdown.reduce((s, i) => s + i.totalQuantity, 0),
      "",
      "",
      itemSalesBreakdown.reduce((s, i) => s + i.totalRevenue, 0),
    ]);
  }
  styleTableSheet(
    wsSales,
    salesHeaders,
    new Set([5, 6]),
    new Set([1, 3, 4]),
    new Set([2]),
    itemSalesBreakdown.length > 0
  );

  // Ensure columnLetters helper doesn't appear unused if ever checked
  void columnLetter;

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `qreats-${period.mode}-report-${period.label.replace(/\s+/g, "_")}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
