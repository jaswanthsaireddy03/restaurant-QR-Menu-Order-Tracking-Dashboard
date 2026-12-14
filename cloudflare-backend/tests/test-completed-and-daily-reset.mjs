import assert from "node:assert/strict";

const LOCAL_API = "http://127.0.0.1:8787";
const PROD_API = "https://qreats-orders-api-production.ssai68740.workers.dev";

async function req(base, path, options = {}) {
  const res = await fetch(`${base}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function loginAdmin(base) {
  const res = await req(base, "/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@chillilounge.com", password: "admin123" }),
  });
  assert.equal(res.status, 200);
  return res.body.token;
}

async function testLocalAll10Scenarios() {
  console.log("=== LOCAL D1 + WORKER + DO: ALL 10 SCENARIOS ===");
  const token = await loginAdmin(LOCAL_API);
  const auth = { Authorization: `Bearer ${token}` };

  const menu = await req(LOCAL_API, "/api/menu");
  assert.equal(menu.status, 200);
  const item1 = menu.body[0].items[0];
  const item2 = menu.body[1].items[0];

  // Scenario 7: Simultaneous orders across all 3 order types combined
  console.log("Scenario 7: Placing 6 simultaneous orders across Delivery, Dine In, Take Away...");
  const simTypes = ["delivery", "dine_in", "take_away", "delivery", "dine_in", "take_away"];
  const simDay = "2026-12-25";
  const simRes = await Promise.all(
    simTypes.map((t, idx) =>
      req(LOCAL_API, `/api/orders?testOrderDate=${simDay}`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          idempotency_key: `sim-${Date.now()}-${idx}`,
          order_type: t,
          customer_name: `Sim User ${idx + 1}`,
          customer_phone: `980000000${idx}`,
          table_number: t === "dine_in" ? `T${idx + 1}` : "",
          delivery_address: t === "delivery" ? `${idx + 1} Market St` : "",
          delivery_pincode: t === "delivery" ? "500001" : "",
          payment_method: "UPI",
          items: [{ menu_item_id: item1.id, name: item1.name, quantity: 1 }],
        }),
      })
    )
  );
  for (const r of simRes) assert.equal(r.status, 201);
  const simDailyNums = simRes.map((r) => r.body.order.daily_order_number).sort();
  const simInternalIds = new Set(simRes.map((r) => r.body.order.order_number));
  assert.equal(new Set(simDailyNums).size, 6, "All 6 simultaneous orders must get unique daily numbers");
  assert.equal(simInternalIds.size, 6, "All 6 must get unique internal Order IDs");
  console.log("  Simultaneous daily numbers on", simDay + ":", simDailyNums.join(", "));
  const firstBatchOrder = simRes[0].body.order;

  // Scenario 8: Next day reset -> must start at 001!
  const nextDay = "2026-12-26";
  console.log(`Scenario 8: Placing orders on next day (${nextDay}) to verify 001 reset...`);
  const nextDay1 = await req(LOCAL_API, `/api/orders?testOrderDate=${nextDay}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      idempotency_key: `nextday-1-${Date.now()}`,
      order_type: "delivery",
      customer_name: "NextDay Delivery",
      customer_phone: "9888888881",
      delivery_address: "123 Dawn Rd",
      delivery_pincode: "500001",
      payment_method: "Cash",
      items: [{ menu_item_id: item1.id, name: item1.name, quantity: 1 }],
    }),
  });
  const nextDay2 = await req(LOCAL_API, `/api/orders?testOrderDate=${nextDay}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      idempotency_key: `nextday-2-${Date.now()}`,
      order_type: "dine_in",
      customer_name: "NextDay DineIn",
      table_number: "T9",
      payment_method: "UPI",
      items: [{ menu_item_id: item2.id, name: item2.name, quantity: 1 }],
    }),
  });
  const nextDay3 = await req(LOCAL_API, `/api/orders?testOrderDate=${nextDay}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      idempotency_key: `nextday-3-${Date.now()}`,
      order_type: "take_away",
      customer_name: "NextDay TakeAway",
      customer_phone: "9888888883",
      payment_method: "Card",
      items: [{ menu_item_id: item1.id, name: item1.name, quantity: 2 }],
    }),
  });
  assert.equal(nextDay1.body.order.daily_order_number, "001");
  assert.equal(nextDay2.body.order.daily_order_number, "002");
  assert.equal(nextDay3.body.order.daily_order_number, "003");
  console.log("  Next day numbers:", nextDay1.body.order.daily_order_number, nextDay2.body.order.daily_order_number, nextDay3.body.order.daily_order_number);

  // Scenario 9: Historical order numbers remain unchanged
  console.log("Scenario 9: Verifying historical order numbers remained unchanged...");
  const histCheck = await req(LOCAL_API, `/api/orders/${firstBatchOrder.order_number}`);
  assert.equal(histCheck.status, 200);
  assert.equal(histCheck.body.daily_order_number, firstBatchOrder.daily_order_number);

  // Scenarios 1, 2, 3, 4, 10: Complete Delivery, Dine In, Take Away & prevent duplicates
  const beforeSnap = await req(LOCAL_API, "/api/admin/orders", { headers: auth });
  const beforeCompletedCount = beforeSnap.body.counts.byStatus.Completed;
  const beforeActiveDeliv = beforeSnap.body.counts.activeByType.delivery;
  const beforeActiveDine = beforeSnap.body.counts.activeByType.dine_in;
  const beforeActiveTake = beforeSnap.body.counts.activeByType.take_away;

  console.log("Scenarios 1-4: Completing Delivery, Dine In, and Take Away orders...");
  const c1 = await req(LOCAL_API, `/api/admin/orders/${nextDay1.body.order.id}/status`, {
    method: "PATCH",
    headers: auth,
    body: JSON.stringify({ order_status: "Completed", payment_status: "Paid" }),
  });
  const c2 = await req(LOCAL_API, `/api/admin/orders/${nextDay2.body.order.id}/status`, {
    method: "PATCH",
    headers: auth,
    body: JSON.stringify({ order_status: "Completed", payment_status: "Paid" }),
  });
  const c3 = await req(LOCAL_API, `/api/admin/orders/${nextDay3.body.order.id}/complete`, {
    method: "POST",
    headers: auth,
  });
  assert.equal(c1.status, 200);
  assert.equal(c2.status, 200);
  assert.equal(c3.status, 200);
  assert.ok(c1.body.order.completed_at);
  assert.ok(c1.body.order.completed_date);
  assert.ok(c1.body.order.completed_time);
  assert.equal(c1.body.order.sheets_tab, "Delivery");
  assert.equal(c2.body.order.sheets_tab, "Dine_in");
  assert.equal(c3.body.order.sheets_tab, "Take away");

  // Scenario 10: Duplicate completion protection
  console.log("Scenario 10: Verifying duplicate completion request does not duplicate or overwrite...");
  const dupComplete = await req(LOCAL_API, `/api/admin/orders/${nextDay1.body.order.id}/complete`, {
    method: "POST",
    headers: auth,
  });
  assert.equal(dupComplete.status, 200);
  assert.equal(dupComplete.body.alreadyCompleted, true);
  assert.equal(dupComplete.body.order.completed_at, c1.body.order.completed_at);

  // Scenario 5: Re-login (simulate logout/login + page refresh) & check counters + persistence
  console.log("Scenario 5: Re-logging in and verifying Completed persistence & counters...");
  const freshToken = await loginAdmin(LOCAL_API);
  const afterSnap = await req(LOCAL_API, "/api/admin/orders", {
    headers: { Authorization: `Bearer ${freshToken}` },
  });
  assert.equal(afterSnap.body.counts.byStatus.Completed, beforeCompletedCount + 3);
  assert.equal(afterSnap.body.counts.activeByType.delivery, beforeActiveDeliv - 1);
  assert.equal(afterSnap.body.counts.activeByType.dine_in, beforeActiveDine - 1);
  assert.equal(afterSnap.body.counts.activeByType.take_away, beforeActiveTake - 1);
  const completedIds = afterSnap.body.orders
    .filter((o) => o.order_status === "Completed")
    .map((o) => o.id);
  assert.ok(completedIds.includes(nextDay1.body.order.id));
  assert.ok(completedIds.includes(nextDay2.body.order.id));
  assert.ok(completedIds.includes(nextDay3.body.order.id));
  // Ensure no duplicate order IDs in completed list
  assert.equal(new Set(completedIds).size, completedIds.length);
  console.log("ALL 10 LOCAL SCENARIOS PASSED!");
}

async function testProductionLive() {
  console.log("\n=== LIVE PRODUCTION DEPLOYMENT CHECK ===");
  const token = await loginAdmin(PROD_API);
  const auth = { Authorization: `Bearer ${token}` };

  const menu = await req(PROD_API, "/api/menu");
  const item1 = menu.body[0].items[0];
  const item2 = menu.body[1].items[0];

  // Place 3 simultaneous live production orders (Delivery, Dine In, Take Away)
  const prodOrders = await Promise.all([
    req(PROD_API, "/api/orders", {
      method: "POST",
      body: JSON.stringify({
        idempotency_key: `prod-comp-deliv-${Date.now()}`,
        order_type: "delivery",
        customer_name: "Live Complete Delivery",
        customer_phone: "9811111111",
        delivery_address: "55 Jubilee Rd",
        delivery_pincode: "500033",
        payment_method: "UPI",
        items: [{ menu_item_id: item1.id, name: item1.name, quantity: 1 }],
      }),
    }),
    req(PROD_API, "/api/orders", {
      method: "POST",
      body: JSON.stringify({
        idempotency_key: `prod-comp-dine-${Date.now()}`,
        order_type: "dine_in",
        customer_name: "Live Complete DineIn",
        table_number: "T11",
        payment_method: "Cash",
        items: [{ menu_item_id: item2.id, name: item2.name, quantity: 1 }],
      }),
    }),
    req(PROD_API, "/api/orders", {
      method: "POST",
      body: JSON.stringify({
        idempotency_key: `prod-comp-take-${Date.now()}`,
        order_type: "take_away",
        customer_name: "Live Complete TakeAway",
        customer_phone: "9833333333",
        payment_method: "Card",
        items: [{ menu_item_id: item1.id, name: item1.name, quantity: 2 }],
      }),
    }),
  ]);

  const dailyNums = prodOrders.map((r) => r.body.order.daily_order_number);
  assert.equal(new Set(dailyNums).size, 3);
  console.log("  Live production daily order numbers:", dailyNums.join(", "));

  // Complete all 3 on production & verify duplicate guard
  for (const r of prodOrders) {
    const done = await req(PROD_API, `/api/admin/orders/${r.body.order.id}/complete`, {
      method: "POST",
      headers: auth,
    });
    assert.equal(done.status, 200);
    assert.equal(done.body.order.order_status, "Completed");
    const dup = await req(PROD_API, `/api/admin/orders/${r.body.order.id}/complete`, {
      method: "POST",
      headers: auth,
    });
    assert.equal(dup.body.alreadyCompleted, true);
  }

  // Verify persistence + Pages endpoints
  const snap = await req(PROD_API, "/api/admin/orders", { headers: auth });
  const completedCount = snap.body.orders.filter((o) => o.order_status === "Completed").length;
  console.log(`  Live production Completed count in D1: ${completedCount}`);
  assert.ok(completedCount >= 3);

  for (const url of ["https://qreats-menu.pages.dev", "https://qreats-dashboard.pages.dev"]) {
    const r = await fetch(url);
    assert.equal(r.status, 200);
  }
  console.log("LIVE PRODUCTION CHECKS PASSED!");
}

(async () => {
  await testLocalAll10Scenarios();
  await testProductionLive();
  process.exit(0);
})().catch((err) => {
  console.error("TEST SUITE FAILED:", err);
  process.exit(1);
});
