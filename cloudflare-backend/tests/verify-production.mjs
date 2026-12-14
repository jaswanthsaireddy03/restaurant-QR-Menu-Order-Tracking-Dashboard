import assert from "node:assert/strict";

const API = "https://qreats-orders-api-production.ssai68740.workers.dev";
const MENU_URL = "https://qreats-menu.pages.dev";
const DASHBOARD_URL = "https://qreats-dashboard.pages.dev";

async function req(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function run() {
  console.log("1. Checking deployed Pages frontends...");
  for (const url of [MENU_URL, `${MENU_URL}/admin/login`, DASHBOARD_URL]) {
    const r = await fetch(url);
    console.log(`   GET ${url} -> HTTP ${r.status}`);
    assert.equal(r.status, 200);
  }

  console.log("2. Checking production Worker /api/health...");
  const health = await req("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.status, "ok");
  assert.equal(health.body.database, "connected");
  assert.equal(health.body.googleSheetsConfigured, true);
  console.log("   Health:", health.body);

  console.log("3. Logging in as admin and connecting production WebSocket...");
  const login = await req("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@chillilounge.com", password: "admin123" }),
  });
  assert.equal(login.status, 200);
  const token = login.body.token;
  assert.ok(token);
  const authHeader = { Authorization: `Bearer ${token}` };

  const wsEvents = [];
  const ws = new WebSocket(
    `wss://qreats-orders-api-production.ssai68740.workers.dev/ws/orders?token=${encodeURIComponent(token)}`
  );
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Prod WS connect timeout")), 8000);
    ws.addEventListener("message", (evt) => {
      if (evt.data === "pong") return;
      const msg = JSON.parse(evt.data);
      wsEvents.push(msg);
      if (msg.type === "connected") {
        clearTimeout(t);
        resolve();
      }
    });
    ws.addEventListener("error", (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
  console.log("   Production WebSocket connected!");

  const menu = await req("/api/menu");
  assert.equal(menu.status, 200);
  const item1 = menu.body[0].items[0];
  const item2 = menu.body[1].items[0];

  console.log("4. Placing live Delivery order (multi-item) with Google Sheets sync...");
  const delivIdem = `prod-verify-deliv-${Date.now()}`;
  const deliv = await req("/api/orders?awaitSync=1", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: delivIdem,
      order_type: "delivery",
      customer_name: "Prod Verify Delivery",
      customer_phone: "9876543210",
      delivery_address: "101 Cloud Way",
      delivery_pincode: "500001",
      special_instructions: "Leave at reception",
      payment_method: "UPI",
      items: [
        { menu_item_id: item1.id, name: item1.name, quantity: 2 },
        { menu_item_id: item2.id, name: item2.name, quantity: 1 },
      ],
    }),
  });
  assert.equal(deliv.status, 201);
  console.log("   Delivery Order:", deliv.body.order.order_number, "sync:", deliv.body.order.sheets_sync_status, deliv.body.order.sheets_last_error);

  console.log("5. Verifying idempotency on production...");
  const dup = await req("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: delivIdem,
      order_type: "delivery",
      customer_name: "Prod Verify Delivery",
      customer_phone: "9876543210",
      delivery_address: "101 Cloud Way",
      delivery_pincode: "500001",
      payment_method: "UPI",
      items: [{ menu_item_id: item1.id, name: item1.name, quantity: 2 }],
    }),
  });
  assert.equal(dup.status, 200);
  assert.equal(dup.body.deduplicated, true);

  console.log("6. Placing live Dine-In & Take Away orders with Google Sheets sync...");
  const dine = await req("/api/orders?awaitSync=1", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `prod-verify-dine-${Date.now()}`,
      order_type: "dine_in",
      customer_name: "Prod Verify DineIn",
      table_number: "T5",
      payment_method: "Cash",
      items: [{ menu_item_id: item1.id, name: item1.name, quantity: 1 }],
    }),
  });
  assert.equal(dine.status, 201);
  console.log("   Dine-In Order:", dine.body.order.order_number, "sync:", dine.body.order.sheets_sync_status, dine.body.order.sheets_last_error);

  const take = await req("/api/orders?awaitSync=1", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `prod-verify-take-${Date.now()}`,
      order_type: "take_away",
      customer_name: "Prod Verify TakeAway",
      customer_phone: "9123456789",
      payment_method: "Card",
      items: [{ menu_item_id: item2.id, name: item2.name, quantity: 2 }],
    }),
  });
  assert.equal(take.status, 201);
  console.log("   Take Away Order:", take.body.order.order_number, "sync:", take.body.order.sheets_sync_status, take.body.order.sheets_last_error);

  console.log("7. Updating Delivery order status -> Preparing & syncing to Google Sheets...");
  const statusUpdate = await req(
    `/api/admin/orders/${deliv.body.order.id}/status?awaitSync=1`,
    {
      method: "PATCH",
      headers: authHeader,
      body: JSON.stringify({ order_status: "Preparing", payment_status: "Paid" }),
    }
  );
  assert.equal(statusUpdate.status, 200);
  console.log("   Status update sync:", statusUpdate.body.order.sheets_sync_status, statusUpdate.body.sheetsSync);

  await new Promise((r) => setTimeout(r, 500));
  const createdEvents = wsEvents.filter((e) => e.type === "order:created").length;
  const updatedEvents = wsEvents.filter((e) => e.type === "order:updated").length;
  console.log(`8. Production WebSocket events received: ${createdEvents} created, ${updatedEvents} updated`);
  assert.ok(createdEvents >= 3);
  assert.ok(updatedEvents >= 1);

  ws.close();
  process.exit(0);
}

run().catch((err) => {
  console.error("PRODUCTION VERIFICATION FAILED:", err);
  process.exit(1);
});
