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

function buildPayload(type, label, item, idx = 1) {
  return {
    idempotency_key: `test-${type}-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    order_type: type,
    customer_name: `${label} ${type} ${idx}`,
    customer_phone: type === "dine_in" ? "" : `980000000${idx}`,
    table_number: type === "dine_in" ? `T${idx}` : "",
    delivery_address: type === "delivery" ? `${idx} Market St, Hyderabad` : "",
    delivery_pincode: type === "delivery" ? "500001" : "",
    payment_method: "UPI",
    items: [{ menu_item_id: item.id, name: item.name, quantity: 1 }],
  };
}

async function testLocalPerTypeCounters() {
  console.log("=== LOCAL D1 + WORKER: INDEPENDENT PER-TYPE DAILY NUMBERING ===");
  const token = await loginAdmin(LOCAL_API);
  const auth = { Authorization: `Bearer ${token}` };

  const menu = await req(LOCAL_API, "/api/menu");
  assert.equal(menu.status, 200);
  const item1 = menu.body[0].items[0];
  const item2 = menu.body[1].items[0];

  const day1 = "2026-12-25";

  // 1. Two Dine In orders -> 001, 002
  console.log("Test 1: Creating 2 Dine In orders on", day1, "-> expect 001, 002...");
  const dine1 = await req(LOCAL_API, `/api/orders?testOrderDate=${day1}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify(buildPayload("dine_in", "Seq", item1, 1)),
  });
  const dine2 = await req(LOCAL_API, `/api/orders?testOrderDate=${day1}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify(buildPayload("dine_in", "Seq", item2, 2)),
  });
  assert.equal(dine1.status, 201);
  assert.equal(dine2.status, 201);
  assert.equal(dine1.body.order.daily_order_number, "001");
  assert.equal(dine2.body.order.daily_order_number, "002");

  // 2. Two Take Away orders -> 001, 002 (independent of Dine In)
  console.log("Test 2: Creating 2 Take Away orders on", day1, "-> expect 001, 002...");
  const take1 = await req(LOCAL_API, `/api/orders?testOrderDate=${day1}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify(buildPayload("take_away", "Seq", item1, 1)),
  });
  const take2 = await req(LOCAL_API, `/api/orders?testOrderDate=${day1}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify(buildPayload("take_away", "Seq", item2, 2)),
  });
  assert.equal(take1.status, 201);
  assert.equal(take2.status, 201);
  assert.equal(take1.body.order.daily_order_number, "001");
  assert.equal(take2.body.order.daily_order_number, "002");

  // 3. Two Delivery orders -> 001, 002 (independent of Dine In & Take Away)
  console.log("Test 3: Creating 2 Delivery orders on", day1, "-> expect 001, 002...");
  const deliv1 = await req(LOCAL_API, `/api/orders?testOrderDate=${day1}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify(buildPayload("delivery", "Seq", item1, 1)),
  });
  const deliv2 = await req(LOCAL_API, `/api/orders?testOrderDate=${day1}`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify(buildPayload("delivery", "Seq", item2, 2)),
  });
  assert.equal(deliv1.status, 201);
  assert.equal(deliv2.status, 201);
  assert.equal(deliv1.body.order.daily_order_number, "001");
  assert.equal(deliv2.body.order.daily_order_number, "002");

  // Simultaneous concurrent orders across all 3 order types (2 more of each -> 003, 004 per type)
  console.log("Concurrency Check: 6 simultaneous orders across Dine In, Take Away, Delivery...");
  const simTypes = ["dine_in", "take_away", "delivery", "dine_in", "take_away", "delivery"];
  const simRes = await Promise.all(
    simTypes.map((t, idx) =>
      req(LOCAL_API, `/api/orders?testOrderDate=${day1}`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify(buildPayload(t, "Sim", item1, idx + 3)),
      })
    )
  );
  for (const r of simRes) assert.equal(r.status, 201);

  for (const t of ["dine_in", "take_away", "delivery"]) {
    const nums = simRes
      .filter((r) => r.body.order.order_type === t)
      .map((r) => r.body.order.daily_order_number)
      .sort();
    assert.deepEqual(nums, ["003", "004"], `Expected ${t} simultaneous orders to get 003, 004`);
  }
  const internalIds = new Set(simRes.map((r) => r.body.order.order_number));
  assert.equal(internalIds.size, 6, "All internal order_number IDs must be globally unique");

  // 4. Complete orders across all 3 types & verify original daily_order_number remains unchanged
  console.log("Test 4: Completing orders and verifying original numbers remain unchanged...");
  for (const r of [dine1, take1, deliv1]) {
    const origNum = r.body.order.daily_order_number;
    const comp = await req(LOCAL_API, `/api/admin/orders/${r.body.order.id}/complete`, {
      method: "POST",
      headers: auth,
    });
    assert.equal(comp.status, 200);
    assert.equal(comp.body.order.order_status, "Completed");
    assert.equal(comp.body.order.daily_order_number, origNum);

    // Duplicate completion protection preserves original number & timestamps
    const dup = await req(LOCAL_API, `/api/admin/orders/${r.body.order.id}/complete`, {
      method: "POST",
      headers: auth,
    });
    assert.equal(dup.body.alreadyCompleted, true);
    assert.equal(dup.body.order.daily_order_number, origNum);
  }

  // 5. Next day automatic reset -> all three counters independently reset to 001!
  const day2 = "2026-12-26";
  console.log("Test 5: Verifying all 3 counters reset independently to 001 on", day2, "...");
  const [nextDine, nextTake, nextDeliv] = await Promise.all([
    req(LOCAL_API, `/api/orders?testOrderDate=${day2}`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify(buildPayload("dine_in", "NextDay", item1, 1)),
    }),
    req(LOCAL_API, `/api/orders?testOrderDate=${day2}`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify(buildPayload("take_away", "NextDay", item1, 1)),
    }),
    req(LOCAL_API, `/api/orders?testOrderDate=${day2}`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify(buildPayload("delivery", "NextDay", item1, 1)),
    }),
  ]);
  assert.equal(nextDine.status, 201);
  assert.equal(nextTake.status, 201);
  assert.equal(nextDeliv.status, 201);
  assert.equal(nextDine.body.order.daily_order_number, "001");
  assert.equal(nextTake.body.order.daily_order_number, "001");
  assert.equal(nextDeliv.body.order.daily_order_number, "001");

  // Historical orders from day1 remain completely unchanged
  const histCheck = await req(LOCAL_API, `/api/orders/${dine2.body.order.order_number}`);
  assert.equal(histCheck.status, 200);
  assert.equal(histCheck.body.daily_order_number, "002");

  console.log("ALL 5 LOCAL PER-TYPE NUMBERING TESTS PASSED!");
}

async function testProductionLive() {
  console.log("\n=== LIVE PRODUCTION DEPLOYMENT CHECK ===");
  const token = await loginAdmin(PROD_API);
  const auth = { Authorization: `Bearer ${token}` };

  const menu = await req(PROD_API, "/api/menu");
  assert.equal(menu.status, 200);
  const item1 = menu.body[0].items[0];
  const item2 = menu.body[1].items[0];

  // Create 2 of each order type on live production sequentially per pair (to verify 001, 002 independently)
  const dine1 = await req(PROD_API, "/api/orders", { method: "POST", body: JSON.stringify(buildPayload("dine_in", "LiveTest", item1, 1)) });
  const dine2 = await req(PROD_API, "/api/orders", { method: "POST", body: JSON.stringify(buildPayload("dine_in", "LiveTest", item2, 2)) });
  const take1 = await req(PROD_API, "/api/orders", { method: "POST", body: JSON.stringify(buildPayload("take_away", "LiveTest", item1, 1)) });
  const take2 = await req(PROD_API, "/api/orders", { method: "POST", body: JSON.stringify(buildPayload("take_away", "LiveTest", item2, 2)) });
  const deliv1 = await req(PROD_API, "/api/orders", { method: "POST", body: JSON.stringify(buildPayload("delivery", "LiveTest", item1, 1)) });
  const deliv2 = await req(PROD_API, "/api/orders", { method: "POST", body: JSON.stringify(buildPayload("delivery", "LiveTest", item2, 2)) });

  for (const r of [dine1, dine2, take1, take2, deliv1, deliv2]) {
    assert.equal(r.status, 201, `Live order failed: ${JSON.stringify(r.body)}`);
  }

  console.log("  Live Dine In:", dine1.body.order.daily_order_number, dine2.body.order.daily_order_number);
  console.log("  Live Take Away:", take1.body.order.daily_order_number, take2.body.order.daily_order_number);
  console.log("  Live Delivery:", deliv1.body.order.daily_order_number, deliv2.body.order.daily_order_number);

  assert.equal(dine1.body.order.daily_order_number, "001");
  assert.equal(dine2.body.order.daily_order_number, "002");
  assert.equal(take1.body.order.daily_order_number, "001");
  assert.equal(take2.body.order.daily_order_number, "002");
  assert.equal(deliv1.body.order.daily_order_number, "001");
  assert.equal(deliv2.body.order.daily_order_number, "002");

  // Complete one of each type and verify original numbers are retained
  for (const r of [dine1, take1, deliv1]) {
    const done = await req(PROD_API, `/api/admin/orders/${r.body.order.id}/complete`, {
      method: "POST",
      headers: auth,
    });
    assert.equal(done.status, 200);
    assert.equal(done.body.order.order_status, "Completed");
    assert.equal(done.body.order.daily_order_number, "001");
  }

  // Test day rollover independently on production via authenticated testOrderDate
  const futureDate = "2026-12-28";
  const [fDine, fTake, fDeliv] = await Promise.all([
    req(PROD_API, `/api/orders?testOrderDate=${futureDate}`, { method: "POST", headers: auth, body: JSON.stringify(buildPayload("dine_in", "LiveTestRollover", item1, 1)) }),
    req(PROD_API, `/api/orders?testOrderDate=${futureDate}`, { method: "POST", headers: auth, body: JSON.stringify(buildPayload("take_away", "LiveTestRollover", item1, 1)) }),
    req(PROD_API, `/api/orders?testOrderDate=${futureDate}`, { method: "POST", headers: auth, body: JSON.stringify(buildPayload("delivery", "LiveTestRollover", item1, 1)) }),
  ]);
  assert.equal(fDine.body.order.daily_order_number, "001");
  assert.equal(fTake.body.order.daily_order_number, "001");
  assert.equal(fDeliv.body.order.daily_order_number, "001");

  console.log("LIVE PRODUCTION CHECKS PASSED!");
}

(async () => {
  const mode = process.argv[2] || "all";
  if (mode === "local" || mode === "all") await testLocalPerTypeCounters();
  if (mode === "prod" || mode === "all") await testProductionLive();
  process.exit(0);
})().catch((err) => {
  console.error("TEST SUITE FAILED:", err);
  process.exit(1);
});
