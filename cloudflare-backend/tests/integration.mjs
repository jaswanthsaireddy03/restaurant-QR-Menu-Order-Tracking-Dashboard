import assert from "node:assert/strict";

const BASE = "http://127.0.0.1:8787";

async function req(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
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
  console.log("1. Testing /api/health...");
  const health = await req("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.status, "ok");
  assert.equal(health.body.database, "connected");
  console.log("   Health OK:", health.body);

  console.log("2. Testing /api/menu and /api/settings...");
  const menu = await req("/api/menu");
  assert.equal(menu.status, 200);
  assert.equal(menu.body.length, 5);
  const settings = await req("/api/settings");
  assert.equal(settings.status, 200);
  assert.equal(settings.body.takeaway_enabled, "true");

  console.log("3. Testing admin auth protection & login...");
  const unauth = await req("/api/admin/orders");
  assert.equal(unauth.status, 401);

  const badLogin = await req("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@chillilounge.com", password: "wrong" }),
  });
  assert.equal(badLogin.status, 401);

  const login = await req("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@chillilounge.com", password: "admin123" }),
  });
  assert.equal(login.status, 200);
  const token = login.body.token;
  assert.ok(token);
  const authHeader = { Authorization: `Bearer ${token}` };

  console.log("4. Testing Durable Object WebSocket connection...");
  const wsEvents = [];
  const ws = new WebSocket(`ws://127.0.0.1:8787/ws/orders?token=${encodeURIComponent(token)}`);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("WS connect timeout")), 5000);
    ws.addEventListener("message", (evt) => {
      if (evt.data === "pong") return;
      const parsed = JSON.parse(evt.data);
      wsEvents.push(parsed);
      if (parsed.type === "connected") {
        clearTimeout(t);
        resolve();
      }
    });
    ws.addEventListener("error", (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
  ws.send("ping");
  console.log("   WebSocket connected!");

  const firstItem = menu.body[0].items[0]; // Chicken 65 (280)
  const secondItem = menu.body[1].items[0]; // Chicken Biryani (350)

  console.log("5. Testing Delivery order creation + WS broadcast...");
  const delivIdem = `test-deliv-${Date.now()}`;
  const delivRes = await req("/api/orders?awaitSync=1", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: delivIdem,
      order_type: "delivery",
      customer_name: "Test Delivery User",
      customer_phone: "9876543210",
      delivery_address: "42 Spice Street",
      delivery_pincode: "500001",
      special_instructions: "Ring bell twice",
      payment_method: "UPI",
      items: [
        { menu_item_id: firstItem.id, name: firstItem.name, quantity: 2 },
        { menu_item_id: secondItem.id, name: secondItem.name, quantity: 1 },
      ],
    }),
  });
  assert.equal(delivRes.status, 201);
  const delivOrder = delivRes.body.order;
  assert.match(delivOrder.order_number, /^DLV-\d+$/);
  assert.equal(delivOrder.total_item_count, 3);
  assert.equal(delivOrder.grand_total, firstItem.price * 2 + secondItem.price);
  assert.equal(delivOrder.sheets_tab, "Delivery");
  assert.equal(delivOrder.items.length, 2);

  console.log("6. Testing Idempotency (duplicate submission prevention)...");
  const dupRes = await req("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: delivIdem,
      order_type: "delivery",
      customer_name: "Test Delivery User",
      customer_phone: "9876543210",
      delivery_address: "42 Spice Street",
      delivery_pincode: "500001",
      payment_method: "UPI",
      items: [
        { menu_item_id: firstItem.id, name: firstItem.name, quantity: 2 },
      ],
    }),
  });
  assert.equal(dupRes.status, 200);
  assert.equal(dupRes.body.deduplicated, true);
  assert.equal(dupRes.body.order.id, delivOrder.id);

  console.log("7. Testing Dine-In & Take Away orders...");
  const dineRes = await req("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `test-dine-${Date.now()}`,
      order_type: "dine_in",
      customer_name: "Test DineIn User",
      table_number: "T7",
      payment_method: "Cash",
      items: [{ menu_item_id: firstItem.id, name: firstItem.name, quantity: 1 }],
    }),
  });
  assert.equal(dineRes.status, 201);
  assert.match(dineRes.body.order.order_number, /^D-\d+$/);
  assert.equal(dineRes.body.order.sheets_tab, "Dine_in");

  const takeRes = await req("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `test-take-${Date.now()}`,
      order_type: "take_away",
      customer_name: "Test TakeAway User",
      customer_phone: "9123456789",
      payment_method: "Card",
      items: [{ menu_item_id: secondItem.id, name: secondItem.name, quantity: 2 }],
    }),
  });
  assert.equal(takeRes.status, 201);
  assert.match(takeRes.body.order.order_number, /^TK-\d+$/);
  assert.equal(takeRes.body.order.sheets_tab, "Take away");

  console.log("8. Testing validation & sold-out protection...");
  const invalidDine = await req("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `test-bad-${Date.now()}`,
      order_type: "dine_in",
      customer_name: "Missing Table",
      items: [{ menu_item_id: firstItem.id, name: firstItem.name, quantity: 1 }],
    }),
  });
  assert.equal(invalidDine.status, 400);

  // Temporarily mark firstItem unavailable and verify order rejection
  await req(`/api/admin/menu-items/${firstItem.id}`, {
    method: "PUT",
    headers: authHeader,
    body: JSON.stringify({ available: false }),
  });
  const soldOutRes = await req("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `test-soldout-${Date.now()}`,
      order_type: "take_away",
      customer_name: "Sold Out Test",
      customer_phone: "9999999999",
      items: [{ menu_item_id: firstItem.id, name: firstItem.name, quantity: 1 }],
    }),
  });
  assert.equal(soldOutRes.status, 400);
  await req(`/api/admin/menu-items/${firstItem.id}`, {
    method: "PUT",
    headers: authHeader,
    body: JSON.stringify({ available: true }),
  });

  console.log("9. Testing status transition rules & updates...");
  const invalidTransition = await req(
    `/api/admin/orders/${dineRes.body.order.id}/status`,
    {
      method: "PATCH",
      headers: authHeader,
      body: JSON.stringify({ order_status: "Out for Delivery" }),
    }
  );
  assert.equal(invalidTransition.status, 400);

  const validTransition = await req(
    `/api/admin/orders/${delivOrder.id}/status?awaitSync=1`,
    {
      method: "PATCH",
      headers: authHeader,
      body: JSON.stringify({
        order_status: "Out for Delivery",
        payment_status: "Paid",
      }),
    }
  );
  assert.equal(validTransition.status, 200);
  assert.equal(validTransition.body.order.order_status, "Out for Delivery");
  assert.equal(validTransition.body.order.payment_status, "Paid");

  console.log("10. Testing 5 simultaneous orders...");
  const batch = await Promise.all(
    Array.from({ length: 5 }).map((_, idx) =>
      req("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: `test-conc-${Date.now()}-${idx}`,
          order_type: "take_away",
          customer_name: `Concurrent ${idx}`,
          customer_phone: `900000000${idx}`,
          items: [{ menu_item_id: secondItem.id, name: secondItem.name, quantity: 1 }],
        }),
      })
    )
  );
  const concNumbers = new Set(batch.map((r) => r.body.order.order_number));
  assert.equal(concNumbers.size, 5);

  // Give WebSocket a moment to receive all broadcasts
  await new Promise((r) => setTimeout(r, 400));
  const createdWsCount = wsEvents.filter((e) => e.type === "order:created").length;
  const updatedWsCount = wsEvents.filter((e) => e.type === "order:updated").length;
  console.log(`   WS events received: ${createdWsCount} order:created, ${updatedWsCount} order:updated`);
  assert.ok(createdWsCount >= 8, "Expected all created orders broadcast via WebSocket");
  assert.ok(updatedWsCount >= 1, "Expected order:updated broadcast via WebSocket");

  const listRes = await req("/api/admin/orders", { headers: authHeader });
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.orders.length >= 8);
  assert.ok(listRes.body.counts.byStatus.New >= 7);

  ws.close();
  console.log("ALL INTEGRATION TESTS PASSED!");
}

run().catch((err) => {
  console.error("INTEGRATION TEST FAILED:", err);
  process.exit(1);
});
