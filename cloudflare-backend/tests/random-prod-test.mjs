import assert from "node:assert/strict";

const API = "https://qreats-orders-api-production.ssai68740.workers.dev";

const FIRST_NAMES = ["Aarav", "Diya", "Rohan", "Sneha", "Vikram", "Ananya", "Kabir", "Meera"];
const LAST_NAMES = ["Sharma", "Reddy", "Nair", "Patel", "Iyer", "Verma", "Rao", "Kulkarni"];
const STREETS = ["MG Road", "Banjara Hills", "Jubilee Hills", "Indiranagar", "Koramangala", "Hitech City"];
const PAYMENTS = ["Cash", "UPI", "Card"];
const NOTES = [
  "Extra spicy please",
  "Less oil, no onion",
  "Pack cutlery and extra raita",
  "Call on arrival",
  "",
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomPhone() {
  return `9${randInt(100000000, 999999999)}`;
}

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
  const menuRes = await req("/api/menu");
  assert.equal(menuRes.status, 200);
  const allItems = menuRes.body.flatMap((c) => c.items.filter((i) => i.available));
  assert.ok(allItems.length >= 3, "Expected at least 3 available menu items");

  const login = await req("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@chillilounge.com", password: "admin123" }),
  });
  assert.equal(login.status, 200);
  const token = login.body.token;
  const authHeader = { Authorization: `Bearer ${token}` };

  const wsEvents = [];
  const ws = new WebSocket(
    `wss://qreats-orders-api-production.ssai68740.workers.dev/ws/orders?token=${encodeURIComponent(token)}`
  );
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("WS connect timeout")), 8000);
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

  const pickItems = () => {
    const count = randInt(2, 3);
    const chosen = [];
    const used = new Set();
    while (chosen.length < count) {
      const item = pick(allItems);
      if (used.has(item.id)) continue;
      used.add(item.id);
      chosen.push({
        menu_item_id: item.id,
        name: item.name,
        price: item.price,
        quantity: randInt(1, 3),
      });
    }
    return chosen;
  };

  const specs = [
    {
      order_type: "delivery",
      customer_name: `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
      customer_phone: randomPhone(),
      delivery_address: `Flat ${randInt(101, 909)}, ${pick(STREETS)}`,
      delivery_pincode: `5000${randInt(10, 99)}`,
      special_instructions: pick(NOTES),
      payment_method: pick(PAYMENTS),
      items: pickItems(),
    },
    {
      order_type: "dine_in",
      customer_name: `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
      customer_phone: randomPhone(),
      table_number: `T${randInt(1, 20)}`,
      special_instructions: pick(NOTES),
      payment_method: pick(PAYMENTS),
      items: pickItems(),
    },
    {
      order_type: "take_away",
      customer_name: `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
      customer_phone: randomPhone(),
      special_instructions: pick(NOTES),
      payment_method: pick(PAYMENTS),
      items: pickItems(),
    },
  ];

  const createdOrders = [];
  for (const spec of specs) {
    const expectedTotal = spec.items.reduce((s, i) => s + i.price * i.quantity, 0);
    const res = await req("/api/orders?awaitSync=1", {
      method: "POST",
      body: JSON.stringify({
        idempotency_key: `rand-${spec.order_type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...spec,
        items: spec.items.map(({ menu_item_id, name, quantity }) => ({
          menu_item_id,
          name,
          quantity,
        })),
      }),
    });
    assert.equal(res.status, 201);
    const o = res.body.order;
    assert.equal(o.grand_total, expectedTotal);
    createdOrders.push(o);
    console.log(
      `Created ${o.order_type}: ${o.order_number} | ${o.customer_name} | Items: ${o.items.map((i) => `${i.quantity}x ${i.item_name}`).join(", ")} | Total: ₹${o.grand_total} | Payment: ${o.payment_method} | Sheets: ${o.sheets_sync_status}${o.sheets_last_error ? ` (${o.sheets_last_error})` : ""}`
    );
  }

  // Update random order statuses
  const nextStatuses = ["Preparing", "Ready", "Completed"];
  for (let i = 0; i < createdOrders.length; i++) {
    const o = createdOrders[i];
    const targetStatus = o.order_type === "delivery" ? "Out for Delivery" : nextStatuses[i];
    const upd = await req(`/api/admin/orders/${o.id}/status?awaitSync=1`, {
      method: "PATCH",
      headers: authHeader,
      body: JSON.stringify({ order_status: targetStatus, payment_status: "Paid" }),
    });
    assert.equal(upd.status, 200);
    console.log(
      `Updated ${o.order_number} -> ${upd.body.order.order_status} (Paid) | Sheets: ${upd.body.order.sheets_sync_status}`
    );
  }

  await new Promise((r) => setTimeout(r, 600));
  const wsCreated = wsEvents.filter((e) => e.type === "order:created").length;
  const wsUpdated = wsEvents.filter((e) => e.type === "order:updated").length;
  console.log(`WebSocket broadcasts received: ${wsCreated} created, ${wsUpdated} updated`);
  assert.ok(wsCreated >= 3);
  assert.ok(wsUpdated >= 3);

  ws.close();
  process.exit(0);
}

run().catch((err) => {
  console.error("RANDOM TEST FAILED:", err);
  process.exit(1);
});
