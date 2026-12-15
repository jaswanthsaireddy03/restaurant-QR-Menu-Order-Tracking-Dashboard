import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  ALLOWED_STATUSES_BY_TYPE,
  CreateOrderSchema,
  ReopenOrderSchema,
  UpdateOrderSchema,
  UpdateOrderStatusSchema,
  type Env,
  type OrderRecord,
  type OrderType,
} from "./types";
import {
  attachItemsToOrders,
  generateOrderReport,
  getISTDateParts,
  type ReportMode,
} from "./services/reports";
import {
  isAuthorizedAdmin,
  requireAdmin,
  signAdminJwt,
  verifyPassword,
} from "./services/auth";
import {
  broadcastOrderEvent,
  getOrderById,
  retryPendingSheetSyncs,
  syncOrderWithRetries,
} from "./services/order-sync";
import { isGoogleSheetsConfigured } from "./services/google-sheets";
import { rateLimit } from "./middleware/rate-limit";

export { OrdersHub } from "./durable-objects/orders-hub";

const app = new Hono<{ Bindings: Env }>();

function getISTDateAndTime(date = new Date()): {
  orderDate: string;
  orderTime: string;
  isoTimestamp: string;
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

  const getPart = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "00";

  const hour = getPart("hour") === "24" ? "00" : getPart("hour");
  return {
    orderDate: `${getPart("year")}-${getPart("month")}-${getPart("day")}`,
    orderTime: `${hour}:${getPart("minute")}:${getPart("second")}`,
    isoTimestamp: date.toISOString(),
  };
}

function getSheetsTabLabel(orderType: OrderType): string {
  if (orderType === "delivery") return "Delivery";
  if (orderType === "dine_in") return "Dine_in";
  return "Take away";
}

function getOrderPrefix(orderType: OrderType): string {
  if (orderType === "delivery") return "DLV";
  if (orderType === "dine_in") return "D";
  return "TK";
}

// ── Global CORS ─────────────────────────────────────────────────────────────
app.use(
  "*",
  cors({
    origin: (origin, c) => {
      if (!origin) return "*";
      const env = c.env as Env;
      const allowed = (env.ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (allowed.includes(origin)) return origin;
      if (
        origin.endsWith(".pages.dev") ||
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:")
      ) {
        return origin;
      }
      return allowed[0] ?? "";
    },
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
    maxAge: 86400,
  })
);

// ── Request logging ─────────────────────────────────────────────────────────
app.use("*", async (c, next) => {
  const start = Date.now();
  await next();
  const ms = Date.now() - start;
  console.log(
    JSON.stringify({
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: ms,
    })
  );
});

app.onError((err, c) => {
  console.error("[API Error]", err);
  return c.json(
    {
      error: "Internal server error",
      message: c.env.ENVIRONMENT === "development" ? err.message : undefined,
    },
    500
  );
});

// ── Health Check ────────────────────────────────────────────────────────────
app.get("/api/health", async (c) => {
  let dbOk = false;
  try {
    await c.env.DB.prepare("SELECT 1").first();
    dbOk = true;
  } catch (err) {
    console.error("[Health D1 Error]", err);
  }

  return c.json({
    status: dbOk ? "ok" : "degraded",
    environment: c.env.ENVIRONMENT,
    database: dbOk ? "connected" : "error",
    googleSheetsConfigured: isGoogleSheetsConfigured(c.env),
    spreadsheetId: c.env.GOOGLE_SPREADSHEET_ID,
    timestamp: new Date().toISOString(),
  });
});

// ── Public Menu & Settings ──────────────────────────────────────────────────
app.get("/api/menu", async (c) => {
  const categoriesRes = await c.env.DB.prepare(
    "SELECT id, name, emoji, sort_order FROM menu_categories ORDER BY sort_order ASC, name ASC"
  ).all<{ id: string; name: string; emoji: string; sort_order: number }>();

  const itemsRes = await c.env.DB.prepare(
    "SELECT id, name, description, price, available, sort_order, category_id FROM menu_items ORDER BY sort_order ASC, name ASC"
  ).all<{
    id: string;
    name: string;
    description: string;
    price: number;
    available: number;
    sort_order: number;
    category_id: string;
  }>();

  const itemsByCategory = new Map<
    string,
    Array<{
      id: string;
      name: string;
      description: string;
      price: number;
      available: boolean;
    }>
  >();

  for (const item of itemsRes.results ?? []) {
    const list = itemsByCategory.get(item.category_id) ?? [];
    list.push({
      id: item.id,
      name: item.name,
      description: item.description,
      price: item.price,
      available: item.available === 1,
    });
    itemsByCategory.set(item.category_id, list);
  }

  const menu = (categoriesRes.results ?? []).map((cat) => ({
    id: cat.id,
    name: cat.name,
    emoji: cat.emoji,
    items: itemsByCategory.get(cat.id) ?? [],
  }));

  return c.json(menu);
});

app.get("/api/settings", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT key, value FROM settings WHERE key IN ('dine_in_enabled', 'delivery_enabled', 'takeaway_enabled')"
  ).all<{ key: string; value: string }>();

  const map: Record<string, string> = {
    dine_in_enabled: "true",
    delivery_enabled: "true",
    takeaway_enabled: "true",
  };
  for (const row of rows.results ?? []) {
    map[row.key] = row.value;
  }
  return c.json(map);
});

// ── Public Order Placement (Idempotent + D1 Atomic + DO Broadcast + Sheets Sync)
app.post(
  "/api/orders",
  rateLimit({ prefix: "create-order", maxRequests: 30, windowSeconds: 60 }),
  async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = CreateOrderSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: "Validation failed",
          details: parsed.error.flatten().fieldErrors,
        },
        400
      );
    }

    const input = parsed.data;

    // 1. Verify requested order type is enabled
    const settingKeyMap: Record<OrderType, string> = {
      dine_in: "dine_in_enabled",
      delivery: "delivery_enabled",
      take_away: "takeaway_enabled",
    };
    const settingRow = await c.env.DB.prepare(
      "SELECT value FROM settings WHERE key = ?"
    )
      .bind(settingKeyMap[input.order_type])
      .first<{ value: string }>();

    if (settingRow && settingRow.value !== "true") {
      return c.json(
        { error: `${input.order_type.replace("_", " ")} orders are currently disabled.` },
        400
      );
    }

    // 2. Idempotency check: prevent duplicate orders on double-clicks / retries
    const existing = await c.env.DB.prepare(
      "SELECT id FROM orders WHERE idempotency_key = ? LIMIT 1"
    )
      .bind(input.idempotency_key)
      .first<{ id: string }>();

    if (existing) {
      const fullExisting = await getOrderById(c.env.DB, existing.id);
      return c.json({
        success: true,
        deduplicated: true,
        order: fullExisting,
      });
    }

    // 3. Validate all cart items and prices against D1 menu_items
    const allMenuItems = await c.env.DB.prepare(
      "SELECT id, name, price, available FROM menu_items"
    ).all<{ id: string; name: string; price: number; available: number }>();

    const byId = new Map<string, { id: string; name: string; price: number; available: number }>();
    const byName = new Map<string, { id: string; name: string; price: number; available: number }>();
    for (const mi of allMenuItems.results ?? []) {
      byId.set(mi.id, mi);
      byName.set(mi.name.trim().toLowerCase(), mi);
    }

    const resolvedItems: Array<{
      menuItemId: string | null;
      name: string;
      price: number;
      quantity: number;
      subtotal: number;
    }> = [];

    for (const reqItem of input.items) {
      const dbItem =
        (reqItem.menu_item_id ? byId.get(reqItem.menu_item_id) : undefined) ??
        byName.get(reqItem.name.trim().toLowerCase());

      if (!dbItem) {
        return c.json(
          { error: `Menu item "${reqItem.name}" no longer exists.` },
          400
        );
      }
      if (dbItem.available !== 1) {
        return c.json(
          { error: `Menu item "${dbItem.name}" is currently sold out.` },
          400
        );
      }

      resolvedItems.push({
        menuItemId: dbItem.id,
        name: dbItem.name,
        price: dbItem.price,
        quantity: reqItem.quantity,
        subtotal: dbItem.price * reqItem.quantity,
      });
    }

    // 4. Compute totals server-side
    const subtotal = resolvedItems.reduce((acc, i) => acc + i.subtotal, 0);
    const totalItemCount = resolvedItems.reduce((acc, i) => acc + i.quantity, 0);
    const taxRate = parseFloat(c.env.TAX_RATE_PERCENT || "0") || 0;
    const tax = Math.round((subtotal * taxRate) / 100);
    const deliveryChargeCfg =
      parseFloat(c.env.DELIVERY_CHARGE_AMOUNT || "0") || 0;
    const deliveryCharges =
      input.order_type === "delivery" ? deliveryChargeCfg : 0;
    const discount = Math.min(input.discount ?? 0, subtotal);
    const grandTotal = Math.max(0, subtotal + tax + deliveryCharges - discount);

    // 5. Compute IST date/time (keep created_at and order_date/order_time consistent)
    const now = new Date();
    let ist = getISTDateAndTime(now);
    const requestedTestDate = c.req.query("testOrderDate");
    if (requestedTestDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedTestDate)) {
      const adminOk = await isAuthorizedAdmin(c.req.raw, c.env);
      if (adminOk) {
        const aligned = new Date(`${requestedTestDate}T${ist.orderTime}+05:30`);
        if (!Number.isNaN(aligned.getTime())) {
          ist = getISTDateAndTime(aligned);
        }
      }
    }
    const orderDate = ist.orderDate;
    const orderTime = ist.orderTime;
    const isoTimestamp = ist.isoTimestamp;
    const sheetsTab = getSheetsTabLabel(input.order_type);

    // 5a. Atomically generate independent daily sequential order number per order type (resets to 001 each IST day)
    const dailyRow = await c.env.DB.prepare(
      `INSERT INTO daily_type_counters (order_date, order_type, last_seq, updated_at)
       VALUES (?, ?, 1, datetime('now'))
       ON CONFLICT(order_date, order_type) DO UPDATE SET
         last_seq = last_seq + 1,
         updated_at = datetime('now')
       RETURNING last_seq`
    )
      .bind(orderDate, input.order_type)
      .first<{ last_seq: number }>();

    const dailySeq = dailyRow?.last_seq ?? 1;
    const dailyOrderNumber = String(dailySeq).padStart(3, "0");

    // 5b. Atomically generate globally unique internal Order ID (never resets)
    const counterRow = await c.env.DB.prepare(
      `INSERT INTO counters (key, value) VALUES (?, 1)
       ON CONFLICT(key) DO UPDATE SET value = value + 1
       RETURNING value`
    )
      .bind(input.order_type)
      .first<{ value: number }>();

    const seq = counterRow?.value ?? Date.now();
    const orderNumber = `${getOrderPrefix(input.order_type)}-${seq}`;
    const orderId = crypto.randomUUID();

    // 6. Persist order + items atomically in D1
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `INSERT INTO orders (
          id, order_number, daily_order_number, idempotency_key, order_type, order_date, order_time,
          customer_name, customer_phone, table_number, delivery_address, delivery_pincode,
          total_item_count, subtotal, tax, delivery_charges, discount, grand_total,
          payment_method, payment_status, order_status, special_instructions,
          sheets_tab, sheets_sync_status, sheets_sync_attempts, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 'New', ?, ?, 'pending', 0, ?, ?)`
      ).bind(
        orderId,
        orderNumber,
        dailyOrderNumber,
        input.idempotency_key,
        input.order_type,
        orderDate,
        orderTime,
        input.customer_name,
        input.customer_phone,
        input.table_number,
        input.delivery_address,
        input.delivery_pincode,
        totalItemCount,
        subtotal,
        tax,
        deliveryCharges,
        discount,
        grandTotal,
        input.payment_method,
        input.special_instructions,
        sheetsTab,
        isoTimestamp,
        isoTimestamp
      ),
    ];

    for (const item of resolvedItems) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO order_items (id, order_id, menu_item_id, item_name, quantity, unit_price, subtotal)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          orderId,
          item.menuItemId,
          item.name,
          item.quantity,
          item.price,
          item.subtotal
        )
      );
    }

    try {
      await c.env.DB.batch(statements);
    } catch (err) {
      // Handle race condition where duplicate idempotency_key hit UNIQUE constraint
      const raceExisting = await c.env.DB.prepare(
        "SELECT id FROM orders WHERE idempotency_key = ? LIMIT 1"
      )
        .bind(input.idempotency_key)
        .first<{ id: string }>();
      if (raceExisting) {
        const fullExisting = await getOrderById(c.env.DB, raceExisting.id);
        return c.json({
          success: true,
          deduplicated: true,
          order: fullExisting,
        });
      }
      throw err;
    }

    const createdOrder = await getOrderById(c.env.DB, orderId);
    if (!createdOrder) {
      return c.json({ error: "Order persistence verification failed" }, 500);
    }

    // 7. Broadcast immediately to connected Live Orders Dashboards
    await broadcastOrderEvent(c.env, {
      type: "order:created",
      timestamp: isoTimestamp,
      order: createdOrder,
    });

    // 8. Sync to Google Sheets (background with retries, or awaited if ?awaitSync=1)
    const awaitSync = c.req.query("awaitSync") === "1";
    if (awaitSync) {
      await syncOrderWithRetries(c.env, orderId, "create", 3);
      const updated = await getOrderById(c.env.DB, orderId);
      return c.json(
        { success: true, deduplicated: false, order: updated },
        201
      );
    }

    c.executionCtx.waitUntil(syncOrderWithRetries(c.env, orderId, "create", 3));

    return c.json(
      { success: true, deduplicated: false, order: createdOrder },
      201
    );
  }
);

app.get("/api/orders/:orderNumber", async (c) => {
  const orderNumber = c.req.param("orderNumber");
  const order = await getOrderById(c.env.DB, orderNumber);
  if (!order) {
    return c.json({ error: "Order not found" }, 404);
  }
  return c.json({
    id: order.id,
    order_number: order.order_number,
    daily_order_number: order.daily_order_number,
    display_order_number: order.display_order_number,
    order_type: order.order_type,
    order_date: order.order_date,
    order_time: order.order_time,
    completed_at: order.completed_at,
    completed_date: order.completed_date,
    completed_time: order.completed_time,
    order_status: order.order_status,
    payment_method: order.payment_method,
    payment_status: order.payment_status,
    total_item_count: order.total_item_count,
    subtotal: order.subtotal,
    tax: order.tax,
    delivery_charges: order.delivery_charges,
    discount: order.discount,
    grand_total: order.grand_total,
    sheets_sync_status: order.sheets_sync_status,
    items: order.items,
  });
});

// ── WebSocket Real-Time Hub ─────────────────────────────────────────────────
app.get("/ws/orders", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.json({ error: "Expected WebSocket upgrade" }, 426);
  }

  const authorized = await isAuthorizedAdmin(c.req.raw, c.env);
  if (!authorized) {
    return c.json({ error: "Unauthorized WebSocket connection" }, 401);
  }

  const hubId = c.env.ORDERS_HUB.idFromName("global-orders-hub");
  const stub = c.env.ORDERS_HUB.get(hubId);
  return stub.fetch(c.req.raw);
});

// ── Admin Authentication ────────────────────────────────────────────────────
app.post(
  "/api/admin/login",
  rateLimit({ prefix: "admin-login", maxRequests: 15, windowSeconds: 60 }),
  async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      password?: string;
      accessKey?: string;
    };

    const secret = c.env.ADMIN_JWT_SECRET;
    if (!secret) {
      return c.json({ error: "Server auth secret is not configured" }, 500);
    }

    // Optional staff quick access key login for kitchen dashboard
    if (body.accessKey && c.env.DASHBOARD_ACCESS_KEY) {
      if (body.accessKey === c.env.DASHBOARD_ACCESS_KEY) {
        const token = await signAdminJwt(
          { sub: "staff-dashboard", email: "staff@dinedevine.local", role: "admin" },
          secret
        );
        return c.json({ success: true, token, email: "staff@dinedevine.local" });
      }
      return c.json({ error: "Invalid dashboard access key" }, 401);
    }

    if (!body.email || !body.password) {
      return c.json({ error: "Email and password are required" }, 400);
    }

    const user = await c.env.DB.prepare(
      "SELECT id, email, password_hash FROM admin_users WHERE email = ? LIMIT 1"
    )
      .bind(body.email.trim().toLowerCase())
      .first<{ id: string; email: string; password_hash: string }>();

    if (!user) {
      return c.json({ error: "Invalid email or password" }, 401);
    }

    const valid = await verifyPassword(body.password, user.password_hash);
    if (!valid) {
      return c.json({ error: "Invalid email or password" }, 401);
    }

    const token = await signAdminJwt(
      { sub: user.id, email: user.email, role: "admin" },
      secret
    );

    c.header(
      "Set-Cookie",
      `qreats_admin_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`
    );

    return c.json({
      success: true,
      token,
      user: { id: user.id, email: user.email, role: "admin" },
    });
  }
);

app.post("/api/admin/logout", (c) => {
  c.header(
    "Set-Cookie",
    "qreats_admin_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
  );
  return c.json({ success: true });
});

app.get("/api/admin/me", requireAdmin, (c) => {
  return c.json({ authenticated: true });
});

// ── Protected Admin Order Management ────────────────────────────────────────
app.get("/api/admin/orders", requireAdmin, async (c) => {
  const type = c.req.query("type");
  const status = c.req.query("status");
  const date = c.req.query("date");
  const fromDate = c.req.query("fromDate");
  const toDate = c.req.query("toDate");
  const search = c.req.query("search")?.trim().toLowerCase();
  const limitParam = parseInt(c.req.query("limit") || "2000", 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 10000) : 2000;

  const clauses: string[] = [];
  const params: unknown[] = [];

  if (type && ["delivery", "dine_in", "take_away"].includes(type)) {
    clauses.push("order_type = ?");
    params.push(type);
  }
  if (status) {
    clauses.push("order_status = ?");
    params.push(status);
  }
  const effectiveDateExpr =
    status === "Completed"
      ? "COALESCE(NULLIF(completed_date, ''), order_date)"
      : status
        ? "order_date"
        : "(CASE WHEN order_status = 'Completed' THEN COALESCE(NULLIF(completed_date, ''), order_date) ELSE order_date END)";

  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    clauses.push(`${effectiveDateExpr} = ?`);
    params.push(date);
  } else {
    if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
      clauses.push(`${effectiveDateExpr} >= ?`);
      params.push(fromDate);
    }
    if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      clauses.push(`${effectiveDateExpr} <= ?`);
      params.push(toDate);
    }
  }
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
    params.push(
      patternNoHash,
      patternNoHash,
      patternNoHash,
      pattern,
      pattern,
      pattern
    );
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const ordersRes = await c.env.DB.prepare(
    `SELECT * FROM orders ${whereSql} ORDER BY created_at DESC LIMIT ?`
  )
    .bind(...params, limit)
    .all<Omit<OrderRecord, "items">>();

  const rows = ordersRes.results ?? [];
  const orders: OrderRecord[] = await attachItemsToOrders(c.env.DB, rows);

  // Overall status & type counters (unfiltered by status tab so badges stay accurate)
  const countRows = await c.env.DB.prepare(
    "SELECT order_type, order_status, COUNT(*) as cnt FROM orders GROUP BY order_type, order_status"
  ).all<{ order_type: OrderType; order_status: string; cnt: number }>();

  const counts = {
    total: 0,
    byStatus: {
      New: 0,
      Accepted: 0,
      Preparing: 0,
      Ready: 0,
      "Out for Delivery": 0,
      Completed: 0,
      Cancelled: 0,
    } as Record<string, number>,
    activeByType: {
      delivery: 0,
      dine_in: 0,
      take_away: 0,
    },
  };

  for (const r of countRows.results ?? []) {
    counts.total += r.cnt;
    counts.byStatus[r.order_status] =
      (counts.byStatus[r.order_status] ?? 0) + r.cnt;
    if (r.order_status !== "Completed" && r.order_status !== "Cancelled") {
      counts.activeByType[r.order_type] =
        (counts.activeByType[r.order_type] ?? 0) + r.cnt;
    }
  }

  return c.json({ orders, counts, todayIST: getISTDateParts().orderDate });
});

app.get("/api/admin/reports", requireAdmin, async (c) => {
  const modeParam = c.req.query("mode") || "daily";
  const mode: ReportMode =
    modeParam === "monthly" || modeParam === "custom" ? modeParam : "daily";

  const report = await generateOrderReport(c.env.DB, {
    mode,
    date: c.req.query("date"),
    month: c.req.query("month"),
    startDate: c.req.query("startDate"),
    endDate: c.req.query("endDate"),
    orderType: c.req.query("orderType"),
    orderStatus: c.req.query("orderStatus"),
    paymentStatus: c.req.query("paymentStatus"),
    paymentMethod: c.req.query("paymentMethod"),
    search: c.req.query("search"),
  });

  return c.json(report);
});

app.patch("/api/admin/orders/:id/status", requireAdmin, async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "Order id is required" }, 400);
  const raw = await c.req.json().catch(() => null);
  const parsed = UpdateOrderStatusSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid status payload", details: parsed.error.flatten() },
      400
    );
  }

  const order = await getOrderById(c.env.DB, id);
  if (!order) {
    return c.json({ error: "Order not found" }, 404);
  }

  const allowed = ALLOWED_STATUSES_BY_TYPE[order.order_type];
  if (!allowed.includes(parsed.data.order_status)) {
    return c.json(
      {
        error: `Status "${parsed.data.order_status}" is not valid for ${order.order_type} orders.`,
      },
      400
    );
  }

  // Prevent accidental duplicate completion requests
  if (
    order.order_status === "Completed" &&
    parsed.data.order_status === "Completed" &&
    (!parsed.data.payment_status ||
      parsed.data.payment_status === order.payment_status)
  ) {
    return c.json({
      success: true,
      alreadyCompleted: true,
      order,
    });
  }

  const nextPaymentStatus = parsed.data.payment_status ?? order.payment_status;
  const istNow = getISTDateAndTime();
  const nowIso = istNow.isoTimestamp;
  const isCompleting = parsed.data.order_status === "Completed";
  const wasCompleted = order.order_status === "Completed";
  const completedAt = isCompleting
    ? wasCompleted
      ? order.completed_at || nowIso
      : nowIso
    : null;
  const completedDate = isCompleting
    ? wasCompleted
      ? order.completed_date || istNow.orderDate
      : istNow.orderDate
    : "";
  const completedTime = isCompleting
    ? wasCompleted
      ? order.completed_time || istNow.orderTime
      : istNow.orderTime
    : "";

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE orders
       SET order_status = ?,
           payment_status = ?,
           completed_at = ?,
           completed_date = ?,
           completed_time = ?,
           first_completed_at = CASE
             WHEN ? = 1 THEN COALESCE(first_completed_at, ?)
             ELSE first_completed_at
           END,
           sheets_sync_status = 'pending',
           updated_at = ?
       WHERE id = ?`
    ).bind(
      parsed.data.order_status,
      nextPaymentStatus,
      completedAt,
      completedDate,
      completedTime,
      isCompleting ? 1 : 0,
      completedAt,
      nowIso,
      order.id
    ),
  ];

  if (isCompleting && !wasCompleted) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO order_completion_history (
          id, order_id, event_type, previous_status, new_status, event_at, event_date, event_time, notes
        ) VALUES (?, ?, 'completed', ?, 'Completed', ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        order.id,
        order.order_status,
        nowIso,
        istNow.orderDate,
        istNow.orderTime,
        (order.reopen_count ?? 0) > 0 ? "Re-completed after reopen" : "Marked completed"
      )
    );
  }

  await c.env.DB.batch(statements);

  const updated = await getOrderById(c.env.DB, order.id);
  if (updated) {
    await broadcastOrderEvent(c.env, {
      type: "order:updated",
      timestamp: nowIso,
      order: updated,
    });
  }

  const awaitSync = c.req.query("awaitSync") === "1";
  if (awaitSync) {
    const syncResult = await syncOrderWithRetries(
      c.env,
      order.id,
      "status_update",
      3
    );
    const afterSync = await getOrderById(c.env.DB, order.id);
    return c.json({
      success: true,
      order: afterSync,
      sheetsSync: syncResult,
    });
  }

  c.executionCtx.waitUntil(
    syncOrderWithRetries(c.env, order.id, "status_update", 3)
  );

  return c.json({ success: true, order: updated });
});

app.post("/api/admin/orders/:id/complete", requireAdmin, async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "Order id is required" }, 400);

  const order = await getOrderById(c.env.DB, id);
  if (!order) {
    return c.json({ error: "Order not found" }, 404);
  }

  if (order.order_status === "Completed") {
    return c.json({
      success: true,
      alreadyCompleted: true,
      order,
    });
  }

  const istNow = getISTDateAndTime();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE orders
       SET order_status = 'Completed',
           completed_at = ?,
           completed_date = ?,
           completed_time = ?,
           first_completed_at = COALESCE(first_completed_at, ?),
           sheets_sync_status = 'pending',
           updated_at = ?
       WHERE id = ?`
    ).bind(
      istNow.isoTimestamp,
      istNow.orderDate,
      istNow.orderTime,
      istNow.isoTimestamp,
      istNow.isoTimestamp,
      order.id
    ),
    c.env.DB.prepare(
      `INSERT INTO order_completion_history (
        id, order_id, event_type, previous_status, new_status, event_at, event_date, event_time, notes
      ) VALUES (?, ?, 'completed', ?, 'Completed', ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      order.id,
      order.order_status,
      istNow.isoTimestamp,
      istNow.orderDate,
      istNow.orderTime,
      (order.reopen_count ?? 0) > 0 ? "Re-completed after reopen" : "Marked completed"
    ),
  ]);

  const updated = await getOrderById(c.env.DB, order.id);
  if (updated) {
    await broadcastOrderEvent(c.env, {
      type: "order:updated",
      timestamp: istNow.isoTimestamp,
      order: updated,
    });
  }

  const awaitSync = c.req.query("awaitSync") === "1";
  if (awaitSync) {
    const syncResult = await syncOrderWithRetries(
      c.env,
      order.id,
      "status_update",
      3
    );
    const afterSync = await getOrderById(c.env.DB, order.id);
    return c.json({
      success: true,
      order: afterSync,
      sheetsSync: syncResult,
    });
  }

  c.executionCtx.waitUntil(
    syncOrderWithRetries(c.env, order.id, "status_update", 3)
  );

  return c.json({ success: true, order: updated });
});

app.put("/api/admin/orders/:id", requireAdmin, async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "Order id is required" }, 400);

  const raw = await c.req.json().catch(() => null);
  const parsed = UpdateOrderSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      400
    );
  }

  const order = await getOrderById(c.env.DB, id);
  if (!order) {
    return c.json({ error: "Order not found" }, 404);
  }

  const input = parsed.data;
  const resolvedItems = input.items.map((item) => {
    const qty = item.quantity;
    const price = Math.round(item.unit_price * 100) / 100;
    const itemSubtotal = Math.round(qty * price * 100) / 100;
    return {
      id: item.id && item.id.trim() ? item.id.trim() : crypto.randomUUID(),
      menu_item_id: item.menu_item_id ?? null,
      item_name: item.item_name.trim(),
      customizations: (item.customizations ?? "").trim(),
      quantity: qty,
      unit_price: price,
      subtotal: itemSubtotal,
    };
  });

  const totalItemCount = resolvedItems.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = Math.round(resolvedItems.reduce((sum, i) => sum + i.subtotal, 0) * 100) / 100;
  const tax = input.tax !== undefined ? input.tax : order.tax;
  const deliveryCharges =
    input.order_type === "delivery"
      ? input.delivery_charges !== undefined
        ? input.delivery_charges
        : order.delivery_charges
      : 0;
  const discount = Math.min(
    input.discount !== undefined ? input.discount : order.discount,
    subtotal
  );
  const grandTotal = Math.max(
    0,
    Math.round((subtotal + tax + deliveryCharges - discount) * 100) / 100
  );

  const tableNumber = input.order_type === "dine_in" ? input.table_number.trim() : "";
  const deliveryAddress =
    input.order_type === "delivery" ? input.delivery_address.trim() : "";
  const deliveryPincode =
    input.order_type === "delivery" ? input.delivery_pincode.trim() : "";
  const sheetsTab = getSheetsTabLabel(input.order_type);
  const istNow = getISTDateAndTime();
  const nowIso = istNow.isoTimestamp;

  let nextDailyOrderNumber = order.daily_order_number;
  if (input.order_type !== order.order_type) {
    const conflict = await c.env.DB.prepare(
      `SELECT id FROM orders
       WHERE order_date = ? AND order_type = ? AND daily_order_number = ? AND id != ?
       LIMIT 1`
    )
      .bind(order.order_date, input.order_type, order.daily_order_number, order.id)
      .first<{ id: string }>();

    if (conflict) {
      const seqRow = await c.env.DB.prepare(
        `INSERT INTO daily_type_counters (order_date, order_type, last_seq, updated_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(order_date, order_type) DO UPDATE SET
           last_seq = last_seq + 1,
           updated_at = excluded.updated_at
         RETURNING last_seq`
      )
        .bind(order.order_date, input.order_type, nowIso)
        .first<{ last_seq: number }>();
      nextDailyOrderNumber = String(seqRow?.last_seq ?? 1).padStart(3, "0");
    }
  }

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE orders
       SET order_type = ?,
           daily_order_number = ?,
           customer_name = ?,
           customer_phone = ?,
           table_number = ?,
           delivery_address = ?,
           delivery_pincode = ?,
           total_item_count = ?,
           subtotal = ?,
           tax = ?,
           delivery_charges = ?,
           discount = ?,
           grand_total = ?,
           payment_method = ?,
           payment_status = ?,
           special_instructions = ?,
           sheets_tab = ?,
           sheets_sync_status = 'pending',
           updated_at = ?
       WHERE id = ?`
    ).bind(
      input.order_type,
      nextDailyOrderNumber,
      input.customer_name.trim(),
      input.customer_phone.trim(),
      tableNumber,
      deliveryAddress,
      deliveryPincode,
      totalItemCount,
      subtotal,
      tax,
      deliveryCharges,
      discount,
      grandTotal,
      input.payment_method,
      input.payment_status,
      input.special_instructions.trim(),
      sheetsTab,
      nowIso,
      order.id
    ),
    c.env.DB.prepare("DELETE FROM order_items WHERE order_id = ?").bind(order.id),
  ];

  for (const item of resolvedItems) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO order_items (id, order_id, menu_item_id, item_name, customizations, quantity, unit_price, subtotal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        item.id,
        order.id,
        item.menu_item_id,
        item.item_name,
        item.customizations,
        item.quantity,
        item.unit_price,
        item.subtotal
      )
    );
  }

  statements.push(
    c.env.DB.prepare(
      `INSERT INTO order_completion_history (
        id, order_id, event_type, previous_status, new_status, event_at, event_date, event_time, notes
      ) VALUES (?, ?, 'edited', ?, ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      order.id,
      order.order_status,
      order.order_status,
      nowIso,
      istNow.orderDate,
      istNow.orderTime,
      `Order details updated (${resolvedItems.length} item(s), total ₹${grandTotal})`
    )
  );

  await c.env.DB.batch(statements);

  const updated = await getOrderById(c.env.DB, order.id);
  if (updated) {
    await broadcastOrderEvent(c.env, {
      type: "order:updated",
      timestamp: nowIso,
      order: updated,
    });
  }

  c.executionCtx.waitUntil(
    syncOrderWithRetries(c.env, order.id, "status_update", 3)
  );

  return c.json({ success: true, order: updated });
});

app.post("/api/admin/orders/:id/reopen", requireAdmin, async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "Order id is required" }, 400);

  const raw = await c.req.json().catch(() => ({}));
  const parsed = ReopenOrderSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid reopen payload", details: parsed.error.flatten() },
      400
    );
  }

  const order = await getOrderById(c.env.DB, id);
  if (!order) {
    return c.json({ error: "Order not found" }, 404);
  }

  if (order.order_status !== "Completed") {
    return c.json(
      { error: `Only completed orders can be reopened (current status: ${order.order_status}).` },
      400
    );
  }

  const targetStatus = parsed.data.target_status;
  const allowed = ALLOWED_STATUSES_BY_TYPE[order.order_type];
  if (!allowed.includes(targetStatus)) {
    return c.json(
      { error: `Status "${targetStatus}" is not valid for ${order.order_type} orders.` },
      400
    );
  }

  const istNow = getISTDateAndTime();
  const nowIso = istNow.isoTimestamp;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE orders
       SET order_status = ?,
           completed_at = NULL,
           completed_date = '',
           completed_time = '',
           first_completed_at = COALESCE(first_completed_at, ?),
           reopened_at = ?,
           reopen_count = COALESCE(reopen_count, 0) + 1,
           sheets_sync_status = 'pending',
           updated_at = ?
       WHERE id = ?`
    ).bind(
      targetStatus,
      order.completed_at,
      nowIso,
      nowIso,
      order.id
    ),
    c.env.DB.prepare(
      `INSERT INTO order_completion_history (
        id, order_id, event_type, previous_status, new_status, event_at, event_date, event_time, notes
      ) VALUES (?, ?, 'reopened', 'Completed', ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      order.id,
      targetStatus,
      nowIso,
      istNow.orderDate,
      istNow.orderTime,
      parsed.data.reason || "Reopened from Completed module"
    ),
  ]);

  const updated = await getOrderById(c.env.DB, order.id);
  if (updated) {
    await broadcastOrderEvent(c.env, {
      type: "order:updated",
      timestamp: nowIso,
      order: updated,
    });
  }

  c.executionCtx.waitUntil(
    syncOrderWithRetries(c.env, order.id, "status_update", 3)
  );

  return c.json({ success: true, order: updated });
});

app.post("/api/admin/orders/:id/resync", requireAdmin, async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "Order id is required" }, 400);
  const order = await getOrderById(c.env.DB, id);
  if (!order) {
    return c.json({ error: "Order not found" }, 404);
  }

  const result = await syncOrderWithRetries(c.env, order.id, "status_update", 3);
  const updated = await getOrderById(c.env.DB, order.id);
  return c.json({ success: result.ok, error: result.error, order: updated });
});

app.post("/api/admin/sync-pending", requireAdmin, async (c) => {
  const summary = await retryPendingSheetSyncs(c.env);
  return c.json(summary);
});

// ── Admin Category, Menu Item, Settings & Counter CRUD ──────────────────────
app.get("/api/admin/categories", requireAdmin, async (c) => {
  const cats = await c.env.DB.prepare(
    `SELECT mc.id, mc.name, mc.emoji, mc.sort_order AS sortOrder,
            COUNT(mi.id) AS itemCount
     FROM menu_categories mc
     LEFT JOIN menu_items mi ON mi.category_id = mc.id
     GROUP BY mc.id
     ORDER BY mc.sort_order ASC, mc.name ASC`
  ).all<{
    id: string;
    name: string;
    emoji: string;
    sortOrder: number;
    itemCount: number;
  }>();

  return c.json(
    (cats.results ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      emoji: row.emoji,
      sortOrder: row.sortOrder,
      _count: { items: row.itemCount },
    }))
  );
});

app.post("/api/admin/categories", requireAdmin, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      name: z.string().trim().min(1),
      emoji: z.string().trim().optional().default("🍽️"),
      sortOrder: z.number().int().optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: "Invalid category data" }, 400);
  }

  let sortOrder = parsed.data.sortOrder;
  if (sortOrder === undefined) {
    const maxRow = await c.env.DB.prepare(
      "SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM menu_categories"
    ).first<{ maxOrder: number }>();
    sortOrder = (maxRow?.maxOrder ?? -1) + 1;
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO menu_categories (id, name, emoji, sort_order) VALUES (?, ?, ?, ?)"
  )
    .bind(id, parsed.data.name, parsed.data.emoji || "🍽️", sortOrder)
    .run();

  return c.json(
    { id, name: parsed.data.name, emoji: parsed.data.emoji || "🍽️", sortOrder },
    201
  );
});

app.put("/api/admin/categories/:id", requireAdmin, async (c) => {
  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: string;
    emoji?: string;
    sortOrder?: number;
  };

  const existing = await c.env.DB.prepare(
    "SELECT id, name, emoji, sort_order FROM menu_categories WHERE id = ?"
  )
    .bind(id)
    .first<{ id: string; name: string; emoji: string; sort_order: number }>();

  if (!existing) {
    return c.json({ error: "Category not found" }, 404);
  }

  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const emoji = body.emoji !== undefined ? body.emoji : existing.emoji;
  const sortOrder =
    body.sortOrder !== undefined ? body.sortOrder : existing.sort_order;

  await c.env.DB.prepare(
    "UPDATE menu_categories SET name = ?, emoji = ?, sort_order = ?, updated_at = datetime('now') WHERE id = ?"
  )
    .bind(name, emoji, sortOrder, id)
    .run();

  return c.json({ id, name, emoji, sortOrder });
});

app.delete("/api/admin/categories/:id", requireAdmin, async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "Category id is required" }, 400);
  await c.env.DB.prepare("DELETE FROM menu_items WHERE category_id = ?")
    .bind(id)
    .run();
  await c.env.DB.prepare("DELETE FROM menu_categories WHERE id = ?")
    .bind(id)
    .run();
  return c.json({ success: true });
});

app.get("/api/admin/menu-items", requireAdmin, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT mi.id, mi.name, mi.description, mi.price, mi.available, mi.sort_order AS sortOrder,
            mi.category_id AS categoryId, mc.name AS categoryName, mc.emoji AS categoryEmoji
     FROM menu_items mi
     JOIN menu_categories mc ON mc.id = mi.category_id
     ORDER BY mi.sort_order ASC, mi.name ASC`
  ).all<{
    id: string;
    name: string;
    description: string;
    price: number;
    available: number;
    sortOrder: number;
    categoryId: string;
    categoryName: string;
    categoryEmoji: string;
  }>();

  return c.json(
    (rows.results ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      price: r.price,
      available: r.available === 1,
      sortOrder: r.sortOrder,
      categoryId: r.categoryId,
      category: {
        id: r.categoryId,
        name: r.categoryName,
        emoji: r.categoryEmoji,
      },
    }))
  );
});

app.post("/api/admin/menu-items", requireAdmin, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      name: z.string().trim().min(1),
      description: z.string().trim().optional().default(""),
      price: z.number().min(0),
      categoryId: z.string().min(1),
      available: z.boolean().optional().default(true),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: "Invalid menu item payload" }, 400);
  }

  const maxRow = await c.env.DB.prepare(
    "SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM menu_items WHERE category_id = ?"
  )
    .bind(parsed.data.categoryId)
    .first<{ maxOrder: number }>();

  const id = crypto.randomUUID();
  const sortOrder = (maxRow?.maxOrder ?? -1) + 1;

  await c.env.DB.prepare(
    `INSERT INTO menu_items (id, name, description, price, available, sort_order, category_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      parsed.data.name,
      parsed.data.description,
      parsed.data.price,
      parsed.data.available ? 1 : 0,
      sortOrder,
      parsed.data.categoryId
    )
    .run();

  const cat = await c.env.DB.prepare(
    "SELECT id, name, emoji FROM menu_categories WHERE id = ?"
  )
    .bind(parsed.data.categoryId)
    .first<{ id: string; name: string; emoji: string }>();

  return c.json(
    {
      id,
      name: parsed.data.name,
      description: parsed.data.description,
      price: parsed.data.price,
      available: parsed.data.available,
      sortOrder,
      categoryId: parsed.data.categoryId,
      category: cat ?? { id: parsed.data.categoryId, name: "", emoji: "🍽️" },
    },
    201
  );
});

app.put("/api/admin/menu-items/:id", requireAdmin, async (c) => {
  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: string;
    description?: string;
    price?: number;
    categoryId?: string;
    available?: boolean;
    sortOrder?: number;
  };

  const existing = await c.env.DB.prepare(
    "SELECT * FROM menu_items WHERE id = ?"
  )
    .bind(id)
    .first<{
      id: string;
      name: string;
      description: string;
      price: number;
      available: number;
      sort_order: number;
      category_id: string;
    }>();

  if (!existing) {
    return c.json({ error: "Menu item not found" }, 404);
  }

  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const description =
    body.description !== undefined
      ? body.description.trim()
      : existing.description;
  const price = body.price !== undefined ? body.price : existing.price;
  const categoryId =
    body.categoryId !== undefined ? body.categoryId : existing.category_id;
  const available =
    body.available !== undefined
      ? body.available
        ? 1
        : 0
      : existing.available;
  const sortOrder =
    body.sortOrder !== undefined ? body.sortOrder : existing.sort_order;

  await c.env.DB.prepare(
    `UPDATE menu_items
     SET name = ?, description = ?, price = ?, available = ?, sort_order = ?, category_id = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(name, description, price, available, sortOrder, categoryId, id)
    .run();

  const cat = await c.env.DB.prepare(
    "SELECT id, name, emoji FROM menu_categories WHERE id = ?"
  )
    .bind(categoryId)
    .first<{ id: string; name: string; emoji: string }>();

  return c.json({
    id,
    name,
    description,
    price,
    available: available === 1,
    sortOrder,
    categoryId,
    category: cat ?? { id: categoryId, name: "", emoji: "🍽️" },
  });
});

app.delete("/api/admin/menu-items/:id", requireAdmin, async (c) => {
  const id = c.req.param("id") ?? "";
  if (!id) return c.json({ error: "Menu item id is required" }, 400);
  await c.env.DB.prepare("DELETE FROM menu_items WHERE id = ?").bind(id).run();
  return c.json({ success: true });
});

app.get("/api/admin/settings", requireAdmin, async (c) => {
  const rows = await c.env.DB.prepare("SELECT key, value FROM settings").all<{
    key: string;
    value: string;
  }>();
  const map: Record<string, string> = {};
  for (const r of rows.results ?? []) {
    map[r.key] = r.value;
  }
  return c.json(map);
});

app.put("/api/admin/settings", requireAdmin, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    key?: string;
    value?: string | boolean;
  };
  if (!body.key) {
    return c.json({ error: "Key is required" }, 400);
  }
  await c.env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  )
    .bind(body.key, String(body.value))
    .run();
  return c.json({ key: body.key, value: String(body.value) });
});

app.post("/api/admin/reset-counter", requireAdmin, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { key?: string };
  const normalizedKey = body.key === "takeaway" ? "take_away" : body.key;
  if (
    !normalizedKey ||
    !["dine_in", "delivery", "take_away"].includes(normalizedKey)
  ) {
    return c.json({ error: "Invalid counter key" }, 400);
  }
  await c.env.DB.prepare(
    "INSERT INTO counters (key, value) VALUES (?, 0) ON CONFLICT(key) DO UPDATE SET value = 0"
  )
    .bind(normalizedKey)
    .run();
  return c.json({
    success: true,
    message: `Counter "${normalizedKey}" reset to 0`,
  });
});

// ── Worker Export (HTTP + Cron Sync Retry) ──────────────────────────────────
export default {
  fetch: app.fetch,
  async scheduled(
    _event: ScheduledEvent,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(
      retryPendingSheetSyncs(env).then((res) => {
        console.log("[Cron Sheets Sync]", JSON.stringify(res));
      })
    );
  },
};
