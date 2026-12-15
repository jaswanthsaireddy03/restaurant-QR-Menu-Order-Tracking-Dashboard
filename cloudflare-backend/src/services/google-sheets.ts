import type { Env, OrderRecord, OrderType } from "../types";

export const REQUIRED_COLUMNS = [
  "Order ID",
  "Daily Order Number",
  "Order Date",
  "Order Time",
  "Customer Name",
  "Customer Phone Number",
  "Order Type",
  "Table Number",
  "Delivery Address",
  "Item Name",
  "Item Quantity",
  "Item Price",
  "Item Subtotal",
  "Total Item Count",
  "Subtotal",
  "Tax",
  "Delivery Charges",
  "Discount",
  "Grand Total",
  "Payment Method",
  "Payment Status",
  "Order Status",
  "Completed Date",
  "Completed Time",
  "Special Instructions",
] as const;

const TAB_CANDIDATES: Record<OrderType, string[]> = {
  delivery: ["Delivery"],
  dine_in: ["Dine In", "Dine_in", "Dine-in"],
  take_away: ["Take Away", "Take away", "Take_away", "Takeaway"],
};

const DEFAULT_TAB_NAME: Record<OrderType, string> = {
  delivery: "Delivery",
  dine_in: "Dine_in",
  take_away: "Take away",
};

const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";

let cachedToken: { token: string; expiresAt: number } | null = null;

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlEncodeStr(str: string): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(str));
}

function extractPemAndEmail(env: Env): { email: string; pemBody: string; meta: string } {
  let rawKey = (env.GOOGLE_PRIVATE_KEY ?? "").trim();
  let email = (env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? "").trim();
  const initialLen = rawKey.length;
  const startsWithBrace = rawKey.startsWith("{");
  const hasBegin = rawKey.includes("BEGIN");
  const hasEnd = rawKey.includes("END");

  // Handle full service-account JSON pasted into GOOGLE_PRIVATE_KEY
  if (startsWithBrace) {
    try {
      const parsed = JSON.parse(rawKey) as {
        private_key?: string;
        client_email?: string;
      };
      if (parsed.private_key) rawKey = parsed.private_key.trim();
      if (!email && parsed.client_email) email = parsed.client_email.trim();
    } catch {
      // fall through to regex/string normalization
    }
  }

  // Handle `"private_key": "..."` snippet
  const jsonFieldMatch = rawKey.match(/"private_key"\s*:\s*"([^"]+)"/);
  if (jsonFieldMatch) {
    rawKey = jsonFieldMatch[1];
  }

  // Strip surrounding quotes and trailing commas
  rawKey = rawKey.replace(/^["']+/, "").replace(/["',;]+$/, "");

  // Normalize escaped newlines
  rawKey = rawKey.replace(/\\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\r/g, "");

  // Strip PEM armor headers/footers (even if truncated or missing final dashes)
  const pemBody = rawKey
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/[\s"'\\]/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const meta = `rawLen=${initialLen},bodyLen=${pemBody.length},mod4=${pemBody.length % 4},json=${startsWithBrace},begin=${hasBegin},end=${hasEnd}`;

  if (!pemBody || !/^[A-Za-z0-9+/=]+$/.test(pemBody)) {
    throw new Error(
      `Invalid GOOGLE_PRIVATE_KEY characters (${meta}). Expected PKCS#8 PEM private key from Google service account JSON.`
    );
  }

  const mod4 = pemBody.length % 4;
  if (mod4 === 1) {
    throw new Error(
      `Invalid GOOGLE_PRIVATE_KEY length (${meta}) — key appears truncated or malformed.`
    );
  }

  const padded = mod4 === 0 ? pemBody : pemBody + "=".repeat(4 - mod4);
  return { email, pemBody: padded, meta };
}

function pemToArrayBuffer(pemBody: string, meta = ""): ArrayBuffer {
  let binary: string;
  try {
    binary = atob(pemBody);
  } catch (err) {
    throw new Error(
      `GOOGLE_PRIVATE_KEY base64 decode failed (${meta}): ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function isGoogleSheetsConfigured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_SPREADSHEET_ID?.trim() &&
      env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
      env.GOOGLE_PRIVATE_KEY?.trim()
  );
}

async function getAccessToken(env: Env): Promise<string> {
  if (!isGoogleSheetsConfigured(env)) {
    throw new Error(
      "Google Sheets service account credentials (GOOGLE_SERVICE_ACCOUNT_EMAIL / GOOGLE_PRIVATE_KEY) are not configured"
    );
  }

  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 60 > now) {
    return cachedToken.token;
  }

  const { email, pemBody, meta } = extractPemAndEmail(env);

  const header = base64UrlEncodeStr(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64UrlEncodeStr(
    JSON.stringify({
      iss: email,
      scope: SHEETS_SCOPE,
      aud: OAUTH_TOKEN_URL,
      exp: now + 3600,
      iat: now,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const keyData = pemToArrayBuffer(pemBody, meta);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;

  const res = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google OAuth token exchange failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in?: number };
  cachedToken = {
    token: data.access_token,
    expiresAt: now + (data.expires_in ?? 3600),
  };
  return data.access_token;
}

async function sheetsFetch<T>(
  env: Env,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const token = await getAccessToken(env);
  const spreadsheetId = encodeURIComponent(env.GOOGLE_SPREADSHEET_ID.trim());
  const url = `${SHEETS_API_BASE}/${spreadsheetId}${path}`;

  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 401) {
      cachedToken = null;
    }
    throw new Error(`Google Sheets API error (${res.status}): ${text}`);
  }

  return (await res.json()) as T;
}

function colIndexToA1(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

interface SpreadsheetMeta {
  sheets: Array<{ properties: { sheetId: number; title: string } }>;
}

/**
 * Resolves the target tab name on the spreadsheet (matching existing tabs
 * Delivery / Dine_in / Take away without deleting or duplicating data),
 * creates the tab if missing, and appends any missing required headers to row 1.
 */
export async function ensureTabAndHeaders(
  env: Env,
  orderType: OrderType
): Promise<{ tabTitle: string; headers: string[] }> {
  const meta = await sheetsFetch<SpreadsheetMeta>(
    env,
    "?fields=sheets.properties(sheetId,title)"
  );
  const existingTitles = meta.sheets.map((s) => s.properties.title);
  const candidates = TAB_CANDIDATES[orderType];

  let tabTitle =
    candidates.find((c) => existingTitles.includes(c)) ??
    candidates.find((c) =>
      existingTitles.some((t) => t.toLowerCase() === c.toLowerCase())
    );

  if (tabTitle) {
    // Use exact casing from spreadsheet
    tabTitle =
      existingTitles.find((t) => t.toLowerCase() === tabTitle!.toLowerCase()) ??
      tabTitle;
  } else {
    tabTitle = DEFAULT_TAB_NAME[orderType];
    await sheetsFetch(env, ":batchUpdate", {
      method: "POST",
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: tabTitle } } }],
      }),
    });
  }

  const headerRange = `${quoteSheetName(tabTitle)}!1:1`;
  const headerResp = await sheetsFetch<{ values?: string[][] }>(
    env,
    `/values/${encodeURIComponent(headerRange)}`
  );
  const existingHeaders = (headerResp.values?.[0] ?? []).map((h) => h.trim());
  const lowerExisting = new Set(existingHeaders.map((h) => h.toLowerCase()));

  const missing = REQUIRED_COLUMNS.filter(
    (col) => !lowerExisting.has(col.toLowerCase())
  );

  const finalHeaders = [...existingHeaders, ...missing];
  if (missing.length > 0 || existingHeaders.length === 0) {
    const targetRange = `${quoteSheetName(tabTitle)}!A1:${colIndexToA1(
      finalHeaders.length - 1
    )}1`;
    await sheetsFetch(
      env,
      `/values/${encodeURIComponent(targetRange)}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        body: JSON.stringify({ values: [finalHeaders] }),
      }
    );
  }

  return { tabTitle, headers: finalHeaders };
}

function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function formatOrderTypeLabel(orderType: OrderType): string {
  if (orderType === "delivery") return "Delivery";
  if (orderType === "dine_in") return "Dine In";
  return "Take Away";
}

function findHeaderIndex(headers: string[], ...candidates: string[]): number {
  const normalized = candidates.map((c) => c.toLowerCase());
  return headers.findIndex((h) => normalized.includes(h.trim().toLowerCase()));
}

/**
 * Builds one row per order item aligned to the sheet's exact header columns,
 * repeating Order ID and order-level totals consistently on each item row,
 * while also filling legacy column names if present.
 */
function buildItemRows(order: OrderRecord, headers: string[]): (string | number)[][] {
  const fullAddress = [order.delivery_address, order.delivery_pincode]
    .filter(Boolean)
    .join(", ");
  const itemsJson = JSON.stringify(
    order.items.map((i) => ({
      name: i.item_name,
      price: i.unit_price,
      quantity: i.quantity,
      subtotal: i.subtotal,
    }))
  );

  return order.items.map((item) =>
    headers.map((header) => {
      const h = header.trim().toLowerCase();
      switch (h) {
        case "order id":
        case "order number":
        case "order no":
          return order.order_number;
        case "daily order number":
          return order.daily_order_number;
        case "order date":
          return order.order_date;
        case "order time":
          return order.order_time;
        case "date & time":
          return `${order.order_date} ${order.order_time}`;
        case "customer name":
        case "name":
          return order.customer_name;
        case "customer phone number":
        case "phone number":
          return order.customer_phone;
        case "order type":
        case "type":
          return formatOrderTypeLabel(order.order_type);
        case "table number":
          return order.table_number;
        case "delivery address":
          return fullAddress;
    case "item name":
          return item.customizations
            ? `${item.item_name} (${item.customizations})`
            : item.item_name;
        case "item quantity":
          return item.quantity;
        case "item price":
          return item.unit_price;
        case "item subtotal":
          return item.subtotal;
        case "total item count":
        case "quantity":
          return order.total_item_count;
        case "subtotal":
          return order.subtotal;
        case "tax":
          return order.tax;
        case "delivery charges":
          return order.delivery_charges;
        case "discount":
          return order.discount;
        case "grand total":
        case "total amount":
        case "amount":
          return order.grand_total;
        case "payment method":
          return order.payment_method;
        case "payment status":
          return order.payment_status;
        case "order status":
          return order.order_status;
        case "completed date":
          return order.completed_date || "";
        case "completed time":
          return order.completed_time || "";
        case "special instructions":
          return order.special_instructions;
        case "customer order":
        case "order":
        case "order details":
          return itemsJson;
        default:
          return "";
      }
    })
  );
}

/**
 * Finds all 1-based sheet row numbers matching the given Order ID.
 */
async function findMatchingRowNumbers(
  env: Env,
  tabTitle: string,
  headers: string[],
  orderNumber: string
): Promise<number[]> {
  const idColIdx = findHeaderIndex(headers, "Order ID", "Order number", "Order no");
  if (idColIdx === -1) return [];

  const colLetter = colIndexToA1(idColIdx);
  const range = `${quoteSheetName(tabTitle)}!${colLetter}:${colLetter}`;
  const resp = await sheetsFetch<{ values?: string[][] }>(
    env,
    `/values/${encodeURIComponent(range)}`
  );
  const rows = resp.values ?? [];
  const matched: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cell = (rows[i]?.[0] ?? "").trim();
    if (cell === orderNumber) {
      matched.push(i + 1); // 1-based sheet row index
    }
  }
  return matched;
}

/**
 * Idempotently syncs a full order (1 row per item) into the matching Google Sheet tab.
 * If rows with the same Order ID already exist, updates their status rather than duplicating.
 */
export async function syncOrderToGoogleSheets(
  env: Env,
  order: OrderRecord
): Promise<{ tabTitle: string; rowsWritten: number; deduplicated: boolean }> {
  const { tabTitle, headers } = await ensureTabAndHeaders(env, order.order_type);
  const existingRows = await findMatchingRowNumbers(
    env,
    tabTitle,
    headers,
    order.order_number
  );

  if (existingRows.length > 0) {
    await updateRowsStatus(env, tabTitle, headers, existingRows, order);
    return { tabTitle, rowsWritten: existingRows.length, deduplicated: true };
  }

  const rows = buildItemRows(order, headers);
  const appendRange = `${quoteSheetName(tabTitle)}!A1`;
  await sheetsFetch(
    env,
    `/values/${encodeURIComponent(appendRange)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: "POST",
      body: JSON.stringify({ values: rows }),
    }
  );

  return { tabTitle, rowsWritten: rows.length, deduplicated: false };
}

async function updateRowsStatus(
  env: Env,
  tabTitle: string,
  headers: string[],
  rowNumbers: number[],
  order: OrderRecord
): Promise<void> {
  const statusIdx = findHeaderIndex(headers, "Order Status");
  const paymentIdx = findHeaderIndex(headers, "Payment Status");
  const completedDateIdx = findHeaderIndex(headers, "Completed Date");
  const completedTimeIdx = findHeaderIndex(headers, "Completed Time");
  const data: Array<{ range: string; values: string[][] }> = [];

  for (const rowNum of rowNumbers) {
    if (statusIdx !== -1) {
      const col = colIndexToA1(statusIdx);
      data.push({
        range: `${quoteSheetName(tabTitle)}!${col}${rowNum}`,
        values: [[order.order_status]],
      });
    }
    if (paymentIdx !== -1) {
      const col = colIndexToA1(paymentIdx);
      data.push({
        range: `${quoteSheetName(tabTitle)}!${col}${rowNum}`,
        values: [[order.payment_status]],
      });
    }
    if (completedDateIdx !== -1) {
      const col = colIndexToA1(completedDateIdx);
      if (order.completed_date || order.order_status !== "Completed") {
        data.push({
          range: `${quoteSheetName(tabTitle)}!${col}${rowNum}`,
          values: [[order.completed_date || ""]],
        });
      }
    }
    if (completedTimeIdx !== -1) {
      const col = colIndexToA1(completedTimeIdx);
      if (order.completed_time || order.order_status !== "Completed") {
        data.push({
          range: `${quoteSheetName(tabTitle)}!${col}${rowNum}`,
          values: [[order.completed_time || ""]],
        });
      }
    }
  }

  if (data.length === 0) return;

  await sheetsFetch(env, "/values:batchUpdate", {
    method: "POST",
    body: JSON.stringify({
      valueInputOption: "USER_ENTERED",
      data,
    }),
  });
}

/**
 * Updates all Google Sheet rows for an order when status or payment status changes.
 * If the order hasn't been synced to the sheet yet, inserts it cleanly.
 */
export async function syncOrderStatusToGoogleSheets(
  env: Env,
  order: OrderRecord
): Promise<{ tabTitle: string; rowsUpdated: number }> {
  const { tabTitle, headers } = await ensureTabAndHeaders(env, order.order_type);
  const matchingRows = await findMatchingRowNumbers(
    env,
    tabTitle,
    headers,
    order.order_number
  );

  if (matchingRows.length === 0) {
    const inserted = await syncOrderToGoogleSheets(env, order);
    return { tabTitle: inserted.tabTitle, rowsUpdated: inserted.rowsWritten };
  }

  await updateRowsStatus(env, tabTitle, headers, matchingRows, order);
  return { tabTitle, rowsUpdated: matchingRows.length };
}
