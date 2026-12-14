import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ensureTabAndHeaders,
  syncOrderToGoogleSheets,
  syncOrderStatusToGoogleSheets,
  REQUIRED_COLUMNS,
} from "../src/services/google-sheets";
import type { Env, OrderRecord } from "../src/types";

function makeMockOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: "ord-uuid-1",
    order_number: "DLV-101",
    daily_order_number: "001",
    idempotency_key: "idem-1",
    order_type: "delivery",
    order_date: "2026-12-14",
    order_time: "12:30:00",
    completed_at: null,
    completed_date: "",
    completed_time: "",
    customer_name: "Asha",
    customer_phone: "9876543210",
    table_number: "",
    delivery_address: "100 Main Road",
    delivery_pincode: "500001",
    total_item_count: 3,
    subtotal: 910,
    tax: 0,
    delivery_charges: 0,
    discount: 0,
    grand_total: 910,
    payment_method: "UPI",
    payment_status: "Pending",
    order_status: "New",
    special_instructions: "Extra spicy",
    sheets_tab: "Delivery",
    sheets_sync_status: "pending",
    sheets_sync_attempts: 0,
    sheets_last_error: "",
    sheets_synced_at: null,
    created_at: "2026-12-14T07:00:00Z",
    updated_at: "2026-12-14T07:00:00Z",
    items: [
      {
        id: "i1",
        order_id: "ord-uuid-1",
        menu_item_id: "item-1",
        item_name: "Chicken 65",
        quantity: 2,
        unit_price: 280,
        subtotal: 560,
      },
      {
        id: "i2",
        order_id: "ord-uuid-1",
        menu_item_id: "item-5",
        item_name: "Chicken Biryani",
        quantity: 1,
        unit_price: 350,
        subtotal: 350,
      },
    ],
    ...overrides,
  };
}

async function generateTestEnv(): Promise<Env> {
  const keyPair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  )) as CryptoKeyPair;
  const pkcs8 = (await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)) as ArrayBuffer;
  const b64 = btoa(String.fromCharCode(...new Uint8Array(pkcs8)));
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;

  return {
    DB: {} as D1Database,
    ORDERS_HUB: {} as DurableObjectNamespace,
    ENVIRONMENT: "test",
    GOOGLE_SPREADSHEET_ID: "1RM_7PK-xi2e6BNEkrv4YpuwUpFySvs_agJwWR12vFwg",
    ALLOWED_ORIGINS: "*",
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "test@example.iam.gserviceaccount.com",
    GOOGLE_PRIVATE_KEY: pem,
  };
}

function parseMockBody(body: BodyInit | null | undefined): unknown {
  if (!body) return undefined;
  const s = String(body);
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

describe("Google Sheets API adapter", () => {
  let env: Env;
  let fetchCalls: Array<{ url: string; method: string; body?: unknown }>;

  beforeEach(async () => {
    env = await generateTestEnv();
    fetchCalls = [];
  });

  it("preserves existing Dine_in and Take away tabs and appends missing headers non-destructively", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = parseMockBody(init?.body);
        fetchCalls.push({ url, method, body });

        if (url.includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "tok-123", expires_in: 3600 }));
        }
        if (url.includes("fields=sheets.properties")) {
          return new Response(
            JSON.stringify({
              sheets: [
                { properties: { sheetId: 1, title: "Delivery" } },
                { properties: { sheetId: 2, title: "Dine_in" } },
                { properties: { sheetId: 3, title: "Take away" } },
              ],
            })
          );
        }
        if (url.includes("!1%3A1")) {
          return new Response(
            JSON.stringify({
              values: [["Name", "Table Number", "Order no"]],
            })
          );
        }
        return new Response(JSON.stringify({ updatedCells: 22 }));
      })
    );

    const res = await ensureTabAndHeaders(env, "dine_in");
    expect(res.tabTitle).toBe("Dine_in");
    expect(res.headers.slice(0, 3)).toEqual(["Name", "Table Number", "Order no"]);
    for (const col of REQUIRED_COLUMNS) {
      expect(res.headers).toContain(col);
    }

    const putCall = fetchCalls.find((c) => c.method === "PUT");
    expect(putCall).toBeDefined();
    vi.unstubAllGlobals();
  });

  it("writes one row per order item with consistent Order ID and totals", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = parseMockBody(init?.body);
        fetchCalls.push({ url, method, body });

        if (url.includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "tok-123", expires_in: 3600 }));
        }
        if (url.includes("fields=sheets.properties")) {
          return new Response(
            JSON.stringify({
              sheets: [
                { properties: { sheetId: 1, title: "Delivery" } },
                { properties: { sheetId: 2, title: "Dine_in" } },
                { properties: { sheetId: 3, title: "Take away" } },
              ],
            })
          );
        }
        if (url.includes("!1%3A1")) {
          return new Response(JSON.stringify({ values: [[...REQUIRED_COLUMNS]] }));
        }
        if (url.includes("!A%3AA")) {
          return new Response(JSON.stringify({ values: [["Order ID"]] }));
        }
        return new Response(JSON.stringify({ updates: { updatedRows: 2 } }));
      })
    );

    const order = makeMockOrder();
    const res = await syncOrderToGoogleSheets(env, order);
    expect(res.tabTitle).toBe("Delivery");
    expect(res.rowsWritten).toBe(2);
    expect(res.deduplicated).toBe(false);

    const appendCall = fetchCalls.find((c) => c.url.includes(":append"));
    expect(appendCall).toBeDefined();
    const rows = (appendCall!.body as { values: unknown[][] }).values;
    expect(rows).toHaveLength(2);
    expect(rows[0][0]).toBe("DLV-101");
    expect(rows[1][0]).toBe("DLV-101");
    expect(rows[0][REQUIRED_COLUMNS.indexOf("Daily Order Number")]).toBe("001");
    // Item 1 vs Item 2
    const itemNameIdx = REQUIRED_COLUMNS.indexOf("Item Name");
    const itemQtyIdx = REQUIRED_COLUMNS.indexOf("Item Quantity");
    const grandTotalIdx = REQUIRED_COLUMNS.indexOf("Grand Total");
    expect(rows[0][itemNameIdx]).toBe("Chicken 65");
    expect(rows[0][itemQtyIdx]).toBe(2);
    expect(rows[1][itemNameIdx]).toBe("Chicken Biryani");
    expect(rows[1][itemQtyIdx]).toBe(1);
    // Repeated Grand Total on both rows
    expect(rows[0][grandTotalIdx]).toBe(910);
    expect(rows[1][grandTotalIdx]).toBe(910);
    vi.unstubAllGlobals();
  });

  it("updates all matching rows by Order ID without creating duplicates on status update", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = parseMockBody(init?.body);
        fetchCalls.push({ url, method, body });

        if (url.includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "tok-123", expires_in: 3600 }));
        }
        if (url.includes("fields=sheets.properties")) {
          return new Response(
            JSON.stringify({
              sheets: [{ properties: { sheetId: 1, title: "Delivery" } }],
            })
          );
        }
        if (url.includes("!1%3A1")) {
          return new Response(JSON.stringify({ values: [[...REQUIRED_COLUMNS]] }));
        }
        if (url.includes("!A%3AA")) {
          return new Response(
            JSON.stringify({ values: [["Order ID"], ["DLV-100"], ["DLV-101"], ["DLV-101"]] })
          );
        }
        return new Response(JSON.stringify({ totalUpdatedCells: 4 }));
      })
    );

    const order = makeMockOrder({
      order_status: "Completed",
      payment_status: "Paid",
      completed_at: "2026-12-14T11:00:00Z",
      completed_date: "2026-12-14",
      completed_time: "16:30:00",
    });
    const res = await syncOrderStatusToGoogleSheets(env, order);
    expect(res.rowsUpdated).toBe(2);

    const batchCall = fetchCalls.find((c) => c.url.includes("values:batchUpdate"));
    expect(batchCall).toBeDefined();
    const data = (batchCall!.body as { data: Array<{ range: string; values: string[][] }> }).data;
    expect(data.filter((d) => d.values[0][0] === "Completed")).toHaveLength(2);
    expect(data.some((d) => d.values[0][0] === "Paid")).toBe(true);
    expect(data.some((d) => d.values[0][0] === "2026-12-14")).toBe(true);
    expect(data.some((d) => d.values[0][0] === "16:30:00")).toBe(true);
    vi.unstubAllGlobals();
  });
});
