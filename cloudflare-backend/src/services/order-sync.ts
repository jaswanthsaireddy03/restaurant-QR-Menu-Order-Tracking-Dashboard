import {
  formatDisplayOrderNumber,
  type Env,
  type OrderHistoryRecord,
  type OrderItemRecord,
  type OrderRecord,
} from "../types";
import {
  isGoogleSheetsConfigured,
  syncOrderStatusToGoogleSheets,
  syncOrderToGoogleSheets,
} from "./google-sheets";
import type { BroadcastEvent } from "../durable-objects/orders-hub";

export async function getOrderById(
  db: D1Database,
  orderId: string
): Promise<OrderRecord | null> {
  const row = await db
    .prepare("SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1")
    .bind(orderId, orderId)
    .first<Omit<OrderRecord, "items">>();

  if (!row) return null;

  const itemsResult = await db
    .prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY rowid ASC")
    .bind(row.id)
    .all<OrderItemRecord>();

  let historyRows: OrderHistoryRecord[] = [];
  try {
    const historyResult = await db
      .prepare(
        "SELECT * FROM order_completion_history WHERE order_id = ? ORDER BY event_at DESC, rowid DESC"
      )
      .bind(row.id)
      .all<OrderHistoryRecord>();
    historyRows = historyResult.results ?? [];
  } catch {
    historyRows = [];
  }

  return {
    ...row,
    display_order_number: formatDisplayOrderNumber(
      row.daily_order_number,
      row.order_type,
      row.order_number
    ),
    items: itemsResult.results ?? [],
    completion_history: historyRows,
  };
}

export async function broadcastOrderEvent(
  env: Env,
  event: BroadcastEvent
): Promise<void> {
  try {
    const hubId = env.ORDERS_HUB.idFromName("global-orders-hub");
    const stub = env.ORDERS_HUB.get(hubId);
    await stub.fetch("https://orders-hub/broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    });
  } catch (err) {
    console.error("[OrdersHub Broadcast Error]:", err);
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Syncs an order to Google Sheets with bounded exponential backoff retries
 * for transient errors, recording sync state & error metadata in D1.
 */
export async function syncOrderWithRetries(
  env: Env,
  orderId: string,
  mode: "create" | "status_update" = "create",
  maxAttempts = 3
): Promise<{ ok: boolean; error?: string }> {
  const order = await getOrderById(env.DB, orderId);
  if (!order) return { ok: false, error: "Order not found" };

  if (!isGoogleSheetsConfigured(env)) {
    const msg =
      "Google Sheets service account credentials not configured; queued in D1";
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE orders
       SET sheets_sync_status = 'failed',
           sheets_sync_attempts = sheets_sync_attempts + 1,
           sheets_last_error = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(msg, nowIso, order.id)
      .run();
    return { ok: false, error: msg };
  }

  let lastError = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result =
        mode === "create"
          ? await syncOrderToGoogleSheets(env, order)
          : await syncOrderStatusToGoogleSheets(env, order);

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE orders
         SET sheets_tab = ?,
             sheets_sync_status = 'synced',
             sheets_sync_attempts = sheets_sync_attempts + ?,
             sheets_last_error = '',
             sheets_synced_at = ?,
             updated_at = ?
         WHERE id = ?`
      )
        .bind(result.tabTitle, attempt, nowIso, nowIso, order.id)
        .run();

      const refreshed = await getOrderById(env.DB, order.id);
      if (refreshed) {
        await broadcastOrderEvent(env, {
          type: "order:synced",
          timestamp: nowIso,
          order: refreshed,
        });
      }
      return { ok: true };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(
        `[Sheets Sync] Order ${order.order_number} attempt ${attempt}/${maxAttempts} failed:`,
        lastError
      );
      if (attempt < maxAttempts) {
        await sleep(300 * Math.pow(2, attempt - 1));
      }
    }
  }

  const failNowIso = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE orders
     SET sheets_sync_status = 'failed',
         sheets_sync_attempts = sheets_sync_attempts + ?,
         sheets_last_error = ?,
         updated_at = ?
     WHERE id = ?`
  )
    .bind(maxAttempts, lastError.slice(0, 500), failNowIso, order.id)
    .run();

  const refreshed = await getOrderById(env.DB, order.id);
  if (refreshed) {
    await broadcastOrderEvent(env, {
      type: "order:synced",
      timestamp: new Date().toISOString(),
      order: refreshed,
    });
  }

  return { ok: false, error: lastError };
}

/**
 * Retries up to 15 pending/failed orders from D1 (invoked by Cloudflare Cron Trigger).
 */
export async function retryPendingSheetSyncs(env: Env): Promise<{
  processed: number;
  succeeded: number;
}> {
  if (!isGoogleSheetsConfigured(env)) {
    return { processed: 0, succeeded: 0 };
  }

  const pending = await env.DB.prepare(
    `SELECT id FROM orders
     WHERE sheets_sync_status IN ('pending', 'failed')
       AND sheets_sync_attempts < 20
     ORDER BY created_at ASC
     LIMIT 15`
  ).all<{ id: string }>();

  const rows = pending.results ?? [];
  let succeeded = 0;

  for (const row of rows) {
    const res = await syncOrderWithRetries(env, row.id, "status_update", 2);
    if (res.ok) succeeded++;
  }

  return { processed: rows.length, succeeded };
}
