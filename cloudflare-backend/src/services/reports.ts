import {
  formatDisplayOrderNumber,
  type OrderHistoryRecord,
  type OrderItemRecord,
  type OrderRecord,
} from "../types";

export type ReportMode = "daily" | "monthly" | "custom";

export interface ReportQueryParams {
  mode: ReportMode;
  date?: string;
  month?: string;
  startDate?: string;
  endDate?: string;
  orderType?: string;
  orderStatus?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  search?: string;
}

export interface DailyBreakdownEntry {
  date: string;
  totalOrders: number;
  dineInOrders: number;
  takeAwayOrders: number;
  deliveryOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  revenue: number;
  dineInRevenue: number;
  takeAwayRevenue: number;
  deliveryRevenue: number;
  paidAmount: number;
  unpaidAmount: number;
}

export interface PaymentBreakdownEntry {
  method: string;
  orderCount: number;
  paidCount: number;
  unpaidCount: number;
  cancelledCount: number;
  paidAmount: number;
  unpaidAmount: number;
  totalAmount: number;
}

export interface ItemSalesBreakdownEntry {
  rank: number;
  itemName: string;
  totalQuantity: number;
  orderCount: number;
  totalRevenue: number;
  averagePrice: number;
}

export interface ReportSummary {
  totalOrders: number;
  dineInOrders: number;
  takeAwayOrders: number;
  deliveryOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  paidOrders: number;
  unpaidOrders: number;
  totalRevenue: number;
  dineInRevenue: number;
  takeAwayRevenue: number;
  deliveryRevenue: number;
  paidRevenue: number;
  unpaidAmount: number;
  averageOrderValue: number;
  averageDailyRevenue: number;
  bestPerformingDay: {
    date: string;
    revenue: number;
    orders: number;
  } | null;
}

export interface OrderReportResponse {
  period: {
    mode: ReportMode;
    startDate: string;
    endDate: string;
    month?: string;
    label: string;
    generatedAt: string;
    generatedAtIST: string;
  };
  filters: {
    orderType: string;
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    search: string;
  };
  summary: ReportSummary;
  dailyBreakdown: DailyBreakdownEntry[];
  paymentBreakdown: PaymentBreakdownEntry[];
  itemSalesBreakdown: ItemSalesBreakdownEntry[];
  orders: OrderRecord[];
}

export function getISTDateParts(date = new Date()): {
  orderDate: string;
  orderTime: string;
  isoTimestamp: string;
  displayDateTime: string;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const gp = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hour = gp("hour") === "24" ? "00" : gp("hour");
  const orderDate = `${gp("year")}-${gp("month")}-${gp("day")}`;
  const orderTime = `${hour}:${gp("minute")}:${gp("second")}`;

  const displayParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);
  const dp = (t: string) => displayParts.find((p) => p.type === t)?.value ?? "";
  const dayPeriod = (dp("dayPeriod") || "").toUpperCase();
  const displayDateTime = `${dp("day")} ${dp("month")} ${dp("year")}, ${dp("hour")}:${dp("minute")} ${dayPeriod}`.trim();

  return {
    orderDate,
    orderTime,
    isoTimestamp: date.toISOString(),
    displayDateTime,
  };
}

/**
 * Fetches order_items in chunks of 80 order IDs so we never exceed D1's 100-parameter limit.
 */
export async function attachItemsToOrders(
  db: D1Database,
  rows: Array<Omit<OrderRecord, "items">>
): Promise<OrderRecord[]> {
  if (rows.length === 0) return [];

  const itemMap = new Map<string, OrderItemRecord[]>();
  const historyMap = new Map<string, OrderHistoryRecord[]>();
  const CHUNK_SIZE = 80;

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunkIds = rows.slice(i, i + CHUNK_SIZE).map((r) => r.id);
    const placeholders = chunkIds.map(() => "?").join(",");
    const itemsRes = await db
      .prepare(
        `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY rowid ASC`
      )
      .bind(...chunkIds)
      .all<OrderItemRecord>();

    for (const item of itemsRes.results ?? []) {
      const list = itemMap.get(item.order_id) ?? [];
      list.push(item);
      itemMap.set(item.order_id, list);
    }

    try {
      const histRes = await db
        .prepare(
          `SELECT * FROM order_completion_history WHERE order_id IN (${placeholders}) ORDER BY event_at DESC, rowid DESC`
        )
        .bind(...chunkIds)
        .all<OrderHistoryRecord>();
      for (const hist of histRes.results ?? []) {
        const hlist = historyMap.get(hist.order_id) ?? [];
        hlist.push(hist);
        historyMap.set(hist.order_id, hlist);
      }
    } catch {
      // Ignore if table not present in isolated unit test mocks
    }
  }

  return rows.map((r) => ({
    ...r,
    display_order_number: formatDisplayOrderNumber(
      r.daily_order_number,
      r.order_type,
      r.order_number
    ),
    items: itemMap.get(r.id) ?? [],
    completion_history: historyMap.get(r.id) ?? [],
  }));
}

function getEffectiveOrderDate(order: Pick<OrderRecord, "order_status" | "completed_date" | "order_date">): string {
  if (order.order_status === "Completed" && order.completed_date) {
    return order.completed_date;
  }
  return order.order_date;
}

function getMonthDateRange(monthStr: string): { startDate: string; endDate: string } {
  const [yStr, mStr] = monthStr.split("-");
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${yStr}-${mStr}-01`,
    endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`,
  };
}

function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return dates;
  }
  // Guard against unreasonably huge ranges (> 400 days)
  let cur = start;
  let count = 0;
  while (cur <= end && count < 400) {
    dates.push(cur.toISOString().slice(0, 10));
    cur = new Date(cur.getTime() + 86400000);
    count++;
  }
  return dates;
}

export async function generateOrderReport(
  db: D1Database,
  params: ReportQueryParams
): Promise<OrderReportResponse> {
  const nowIst = getISTDateParts();
  const mode: ReportMode =
    params.mode === "monthly" || params.mode === "custom" ? params.mode : "daily";

  let startDate = nowIst.orderDate;
  let endDate = nowIst.orderDate;
  let periodLabel = nowIst.orderDate;
  let resolvedMonth: string | undefined;

  if (mode === "daily") {
    const target =
      params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
        ? params.date
        : nowIst.orderDate;
    startDate = target;
    endDate = target;
    periodLabel = target;
  } else if (mode === "monthly") {
    const targetMonth =
      params.month && /^\d{4}-\d{2}$/.test(params.month)
        ? params.month
        : nowIst.orderDate.slice(0, 7);
    const range = getMonthDateRange(targetMonth);
    startDate = range.startDate;
    endDate = range.endDate;
    resolvedMonth = targetMonth;
    periodLabel = targetMonth;
  } else {
    const rawStart =
      params.startDate && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate)
        ? params.startDate
        : nowIst.orderDate;
    const rawEnd =
      params.endDate && /^\d{4}-\d{2}-\d{2}$/.test(params.endDate)
        ? params.endDate
        : rawStart;
    if (rawStart <= rawEnd) {
      startDate = rawStart;
      endDate = rawEnd;
    } else {
      startDate = rawEnd;
      endDate = rawStart;
    }
    periodLabel = startDate === endDate ? startDate : `${startDate} to ${endDate}`;
  }

  const effectiveDateSql =
    "(CASE WHEN order_status = 'Completed' THEN COALESCE(NULLIF(completed_date, ''), order_date) ELSE order_date END)";

  const clauses: string[] = [
    `${effectiveDateSql} >= ?`,
    `${effectiveDateSql} <= ?`,
  ];
  const bindParams: unknown[] = [startDate, endDate];

  const orderType = params.orderType || "all";
  if (orderType !== "all" && ["dine_in", "delivery", "take_away"].includes(orderType)) {
    clauses.push("order_type = ?");
    bindParams.push(orderType);
  }

  const orderStatus = params.orderStatus || "all";
  if (orderStatus === "Completed") {
    clauses.push("order_status = 'Completed'");
  } else if (orderStatus === "Cancelled") {
    clauses.push("order_status = 'Cancelled'");
  } else if (orderStatus === "Pending") {
    clauses.push("order_status NOT IN ('Completed', 'Cancelled')");
  } else if (
    orderStatus !== "all" &&
    ["New", "Accepted", "Preparing", "Ready", "Out for Delivery"].includes(orderStatus)
  ) {
    clauses.push("order_status = ?");
    bindParams.push(orderStatus);
  }

  const paymentStatus = params.paymentStatus || "all";
  if (paymentStatus === "Paid") {
    clauses.push("payment_status = 'Paid'");
  } else if (paymentStatus === "Unpaid") {
    clauses.push("payment_status != 'Paid'");
  } else if (
    paymentStatus !== "all" &&
    ["Pending", "Failed", "Refunded"].includes(paymentStatus)
  ) {
    clauses.push("payment_status = ?");
    bindParams.push(paymentStatus);
  }

  const paymentMethod = params.paymentMethod || "all";
  if (paymentMethod !== "all" && ["Cash", "UPI", "Card", "Online"].includes(paymentMethod)) {
    clauses.push("payment_method = ?");
    bindParams.push(paymentMethod);
  }

  const search = (params.search || "").trim().toLowerCase();
  if (search) {
    const searchNoHash = search.startsWith("#") ? search.slice(1) : search;
    const pattern = `%${search}%`;
    const patternNoHash = `%${searchNoHash}%`;
    clauses.push(
      `(LOWER(order_number) LIKE ?
        OR LOWER(daily_order_number) LIKE ?
        OR LOWER(
          (CASE order_type
            WHEN 'dine_in' THEN 'di-'
            WHEN 'take_away' THEN 'ta-'
            WHEN 'delivery' THEN 'dl-'
            ELSE ''
          END) || daily_order_number
        ) LIKE ?
        OR LOWER(customer_name) LIKE ?
        OR LOWER(customer_phone) LIKE ?
        OR LOWER(table_number) LIKE ?)`
    );
    bindParams.push(
      patternNoHash,
      patternNoHash,
      patternNoHash,
      pattern,
      pattern,
      pattern
    );
  }

  const whereSql = `WHERE ${clauses.join(" AND ")}`;
  const rowsRes = await db
    .prepare(`SELECT * FROM orders ${whereSql} ORDER BY created_at DESC`)
    .bind(...bindParams)
    .all<Omit<OrderRecord, "items">>();

  const orders = await attachItemsToOrders(db, rowsRes.results ?? []);

  // Summary Aggregation
  let dineInOrders = 0;
  let takeAwayOrders = 0;
  let deliveryOrders = 0;
  let completedOrders = 0;
  let pendingOrders = 0;
  let cancelledOrders = 0;
  let paidOrders = 0;
  let unpaidOrders = 0;
  let totalRevenue = 0;
  let dineInRevenue = 0;
  let takeAwayRevenue = 0;
  let deliveryRevenue = 0;
  let paidRevenue = 0;
  let unpaidAmount = 0;

  const dailyMap = new Map<string, DailyBreakdownEntry>();
  if (mode === "monthly") {
    for (const d of enumerateDates(startDate, endDate)) {
      dailyMap.set(d, {
        date: d,
        totalOrders: 0,
        dineInOrders: 0,
        takeAwayOrders: 0,
        deliveryOrders: 0,
        completedOrders: 0,
        pendingOrders: 0,
        cancelledOrders: 0,
        revenue: 0,
        dineInRevenue: 0,
        takeAwayRevenue: 0,
        deliveryRevenue: 0,
        paidAmount: 0,
        unpaidAmount: 0,
      });
    }
  }

  const paymentMap = new Map<string, PaymentBreakdownEntry>();
  const itemMap = new Map<
    string,
    { itemName: string; totalQuantity: number; orderIds: Set<string>; totalRevenue: number }
  >();

  for (const o of orders) {
    const isCancelled = o.order_status === "Cancelled";
    const isCompleted = o.order_status === "Completed";
    const isPaid = o.payment_status === "Paid";
    const amount = Number(o.grand_total) || 0;

    if (o.order_type === "dine_in") dineInOrders++;
    else if (o.order_type === "take_away") takeAwayOrders++;
    else if (o.order_type === "delivery") deliveryOrders++;

    if (isCompleted) completedOrders++;
    else if (isCancelled) cancelledOrders++;
    else pendingOrders++;

    if (!isCancelled) {
      totalRevenue += amount;
      if (o.order_type === "dine_in") dineInRevenue += amount;
      else if (o.order_type === "take_away") takeAwayRevenue += amount;
      else if (o.order_type === "delivery") deliveryRevenue += amount;

      if (isPaid) {
        paidOrders++;
        paidRevenue += amount;
      } else {
        unpaidOrders++;
        unpaidAmount += amount;
      }
    }

    // Daily breakdown
    const effDate = getEffectiveOrderDate(o);
    let dayEntry = dailyMap.get(effDate);
    if (!dayEntry) {
      dayEntry = {
        date: effDate,
        totalOrders: 0,
        dineInOrders: 0,
        takeAwayOrders: 0,
        deliveryOrders: 0,
        completedOrders: 0,
        pendingOrders: 0,
        cancelledOrders: 0,
        revenue: 0,
        dineInRevenue: 0,
        takeAwayRevenue: 0,
        deliveryRevenue: 0,
        paidAmount: 0,
        unpaidAmount: 0,
      };
      dailyMap.set(effDate, dayEntry);
    }
    dayEntry.totalOrders++;
    if (o.order_type === "dine_in") dayEntry.dineInOrders++;
    else if (o.order_type === "take_away") dayEntry.takeAwayOrders++;
    else if (o.order_type === "delivery") dayEntry.deliveryOrders++;

    if (isCompleted) dayEntry.completedOrders++;
    else if (isCancelled) dayEntry.cancelledOrders++;
    else dayEntry.pendingOrders++;

    if (!isCancelled) {
      dayEntry.revenue += amount;
      if (o.order_type === "dine_in") dayEntry.dineInRevenue += amount;
      else if (o.order_type === "take_away") dayEntry.takeAwayRevenue += amount;
      else if (o.order_type === "delivery") dayEntry.deliveryRevenue += amount;
      if (isPaid) dayEntry.paidAmount += amount;
      else dayEntry.unpaidAmount += amount;
    }

    // Payment breakdown
    const method = o.payment_method || "Cash";
    let payEntry = paymentMap.get(method);
    if (!payEntry) {
      payEntry = {
        method,
        orderCount: 0,
        paidCount: 0,
        unpaidCount: 0,
        cancelledCount: 0,
        paidAmount: 0,
        unpaidAmount: 0,
        totalAmount: 0,
      };
      paymentMap.set(method, payEntry);
    }
    payEntry.orderCount++;
    if (isCancelled) {
      payEntry.cancelledCount++;
    } else {
      payEntry.totalAmount += amount;
      if (isPaid) {
        payEntry.paidCount++;
        payEntry.paidAmount += amount;
      } else {
        payEntry.unpaidCount++;
        payEntry.unpaidAmount += amount;
      }
    }

    // Item-wise breakdown (exclude cancelled orders from sales)
    if (!isCancelled) {
      for (const item of o.items) {
        const key = item.item_name.trim();
        let entry = itemMap.get(key);
        if (!entry) {
          entry = {
            itemName: key,
            totalQuantity: 0,
            orderIds: new Set<string>(),
            totalRevenue: 0,
          };
          itemMap.set(key, entry);
        }
        entry.totalQuantity += Number(item.quantity) || 0;
        entry.orderIds.add(o.id);
        entry.totalRevenue += Number(item.subtotal) || 0;
      }
    }
  }

  const dailyBreakdown = Array.from(dailyMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const paymentBreakdown = Array.from(paymentMap.values()).sort(
    (a, b) => b.totalAmount - a.totalAmount
  );
  const itemSalesBreakdown: ItemSalesBreakdownEntry[] = Array.from(itemMap.values())
    .sort((a, b) => b.totalQuantity - a.totalQuantity || b.totalRevenue - a.totalRevenue)
    .map((entry, idx) => ({
      rank: idx + 1,
      itemName: entry.itemName,
      totalQuantity: entry.totalQuantity,
      orderCount: entry.orderIds.size,
      totalRevenue: entry.totalRevenue,
      averagePrice:
        entry.totalQuantity > 0
          ? Math.round((entry.totalRevenue / entry.totalQuantity) * 100) / 100
          : 0,
    }));

  const nonCancelledCount = orders.length - cancelledOrders;
  const averageOrderValue =
    nonCancelledCount > 0 ? Math.round((totalRevenue / nonCancelledCount) * 100) / 100 : 0;

  const activeDaysCount =
    mode === "monthly"
      ? dailyBreakdown.filter((d) => d.totalOrders > 0).length || dailyBreakdown.length
      : Math.max(1, dailyBreakdown.length);
  const averageDailyRevenue =
    activeDaysCount > 0 ? Math.round((totalRevenue / activeDaysCount) * 100) / 100 : 0;

  let bestPerformingDay: ReportSummary["bestPerformingDay"] = null;
  for (const d of dailyBreakdown) {
    if (d.totalOrders === 0) continue;
    if (!bestPerformingDay || d.revenue > bestPerformingDay.revenue) {
      bestPerformingDay = {
        date: d.date,
        revenue: d.revenue,
        orders: d.totalOrders,
      };
    }
  }

  return {
    period: {
      mode,
      startDate,
      endDate,
      ...(resolvedMonth ? { month: resolvedMonth } : {}),
      label: periodLabel,
      generatedAt: nowIst.isoTimestamp,
      generatedAtIST: nowIst.displayDateTime,
    },
    filters: {
      orderType,
      orderStatus,
      paymentStatus,
      paymentMethod,
      search: params.search || "",
    },
    summary: {
      totalOrders: orders.length,
      dineInOrders,
      takeAwayOrders,
      deliveryOrders,
      completedOrders,
      pendingOrders,
      cancelledOrders,
      paidOrders,
      unpaidOrders,
      totalRevenue,
      dineInRevenue,
      takeAwayRevenue,
      deliveryRevenue,
      paidRevenue,
      unpaidAmount,
      averageOrderValue,
      averageDailyRevenue,
      bestPerformingDay,
    },
    dailyBreakdown,
    paymentBreakdown,
    itemSalesBreakdown,
    orders,
  };
}
