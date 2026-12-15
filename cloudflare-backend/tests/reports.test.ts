import { describe, it, expect } from "vitest";
import {
  attachItemsToOrders,
  generateOrderReport,
  getISTDateParts,
} from "../src/services/reports";
import type { OrderItemRecord, OrderRecord } from "../src/types";

function makeOrderRow(
  idx: number,
  overrides: Partial<Omit<OrderRecord, "items">> = {}
): Omit<OrderRecord, "items"> {
  const type = idx % 3 === 0 ? "dine_in" : idx % 3 === 1 ? "take_away" : "delivery";
  const prefix = type === "dine_in" ? "D" : type === "take_away" ? "TK" : "DLV";
  return {
    id: `ord-${idx}`,
    order_number: `${prefix}-${idx}`,
    daily_order_number: String(idx).padStart(3, "0"),
    idempotency_key: `idem-${idx}`,
    order_type: type,
    order_date: "2026-12-15",
    order_time: "12:00:00",
    completed_at: "2026-12-15T09:30:00.000Z",
    completed_date: "2026-12-15",
    completed_time: "15:00:00",
    customer_name: `Customer ${idx}`,
    customer_phone: "9876543210",
    table_number: type === "dine_in" ? `T${idx}` : "",
    delivery_address: type === "delivery" ? "100 Road" : "",
    delivery_pincode: type === "delivery" ? "500001" : "",
    total_item_count: 2,
    subtotal: 500,
    tax: 0,
    delivery_charges: 0,
    discount: 0,
    grand_total: 500,
    payment_method: idx % 2 === 0 ? "UPI" : "Cash",
    payment_status: "Paid",
    order_status: "Completed",
    special_instructions: "",
    sheets_tab: "Delivery",
    sheets_sync_status: "synced",
    sheets_sync_attempts: 1,
    sheets_last_error: "",
    sheets_synced_at: "2026-12-15T09:31:00.000Z",
    created_at: "2026-12-15T06:30:00.000Z",
    updated_at: "2026-12-15T09:31:00.000Z",
    ...overrides,
  };
}

function createMockDb(
  orders: Array<Omit<OrderRecord, "items">>,
  items: OrderItemRecord[]
): D1Database {
  return {
    prepare(sql: string) {
      let boundArgs: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          boundArgs = args;
          return stmt;
        },
        async all<T>() {
          if (sql.includes("FROM order_items WHERE order_id IN")) {
            // Ensure chunking never exceeds D1's 100 bind variable limit
            if (boundArgs.length > 99) {
              throw new Error(`too many SQL variables: ${boundArgs.length}`);
            }
            const idSet = new Set(boundArgs.map(String));
            return {
              results: items.filter((it) => idSet.has(it.order_id)) as unknown as T[],
              success: true,
              meta: {},
            };
          }
          if (sql.includes("FROM orders")) {
            const [startDate, endDate] = [String(boundArgs[0]), String(boundArgs[1])];
            const filtered = orders.filter((o) => {
              const eff =
                o.order_status === "Completed" && o.completed_date
                  ? o.completed_date
                  : o.order_date;
              if (eff < startDate || eff > endDate) return false;
              if (sql.includes("order_type = ?") && o.order_type !== boundArgs[2]) return false;
              return true;
            });
            return { results: filtered as unknown as T[], success: true, meta: {} };
          }
          return { results: [] as T[], success: true, meta: {} };
        },
      };
      return stmt as unknown as D1PreparedStatement;
    },
  } as unknown as D1Database;
}

describe("IST date conversion and reporting engine", () => {
  it("converts UTC midnight rollover accurately into Asia/Kolkata", () => {
    // 2026-12-15 18:45:00 UTC == 2026-12-16 00:15:00 IST
    const utcDate = new Date("2026-12-15T18:45:00.000Z");
    const ist = getISTDateParts(utcDate);
    expect(ist.orderDate).toBe("2026-12-16");
    expect(ist.orderTime).toBe("00:15:00");
    expect(ist.isoTimestamp).toBe("2026-12-15T18:45:00.000Z");
  });

  it("handles 250+ orders by chunking order_items queries below D1 bind limit", async () => {
    const orders = Array.from({ length: 250 }, (_, i) => makeOrderRow(i + 1));
    const items: OrderItemRecord[] = orders.map((o, i) => ({
      id: `item-${i + 1}`,
      order_id: o.id,
      menu_item_id: "m1",
      item_name: "Chicken Biryani",
      quantity: 2,
      unit_price: 250,
      subtotal: 500,
    }));

    const db = createMockDb(orders, items);
    const attached = await attachItemsToOrders(db, orders);
    expect(attached).toHaveLength(250);
    expect(attached[0].items).toHaveLength(1);
    expect(attached[249].items).toHaveLength(1);
    expect(attached[0].display_order_number).toBe("TA-001");
  });

  it("excludes cancelled orders from sales revenue and separates paid vs unpaid", async () => {
    const orders = [
      makeOrderRow(1, {
        order_type: "dine_in",
        order_status: "Completed",
        payment_status: "Paid",
        grand_total: 600,
      }),
      makeOrderRow(2, {
        order_type: "take_away",
        order_status: "Preparing",
        completed_at: null,
        completed_date: "",
        completed_time: "",
        payment_status: "Pending",
        grand_total: 400,
      }),
      makeOrderRow(3, {
        order_type: "delivery",
        order_status: "Cancelled",
        completed_at: null,
        completed_date: "",
        completed_time: "",
        payment_status: "Pending",
        grand_total: 900,
      }),
    ];
    const items: OrderItemRecord[] = [
      { id: "i1", order_id: "ord-1", menu_item_id: "m1", item_name: "Chicken 65", quantity: 2, unit_price: 300, subtotal: 600 },
      { id: "i2", order_id: "ord-2", menu_item_id: "m2", item_name: "Veg Fried Rice", quantity: 2, unit_price: 200, subtotal: 400 },
      { id: "i3", order_id: "ord-3", menu_item_id: "m1", item_name: "Chicken 65", quantity: 3, unit_price: 300, subtotal: 900 },
    ];

    const db = createMockDb(orders, items);
    const report = await generateOrderReport(db, { mode: "daily", date: "2026-12-15" });

    expect(report.summary.totalOrders).toBe(3);
    expect(report.summary.completedOrders).toBe(1);
    expect(report.summary.pendingOrders).toBe(1);
    expect(report.summary.cancelledOrders).toBe(1);
    // Cancelled 900 must NOT be in revenue or item sales
    expect(report.summary.totalRevenue).toBe(1000);
    expect(report.summary.paidRevenue).toBe(600);
    expect(report.summary.unpaidAmount).toBe(400);
    expect(report.summary.averageOrderValue).toBe(500);
    expect(report.itemSalesBreakdown.find((i) => i.itemName === "Chicken 65")?.totalQuantity).toBe(2);
  });

  it("builds full monthly breakdown across days in a month", async () => {
    const orders = [
      makeOrderRow(1, { order_date: "2026-11-30", completed_date: "2026-11-30", grand_total: 500 }),
      makeOrderRow(2, { order_date: "2026-12-01", completed_date: "2026-12-01", grand_total: 800 }),
      makeOrderRow(3, { order_date: "2026-12-15", completed_date: "2026-12-15", grand_total: 1200 }),
    ];
    const items: OrderItemRecord[] = [];
    const db = createMockDb(orders, items);
    const report = await generateOrderReport(db, { mode: "monthly", month: "2026-12" });

    expect(report.summary.totalOrders).toBe(2);
    expect(report.summary.totalRevenue).toBe(2000);
    expect(report.dailyBreakdown).toHaveLength(31);
    expect(report.summary.bestPerformingDay).toEqual({
      date: "2026-12-15",
      revenue: 1200,
      orders: 1,
    });
  });
});
