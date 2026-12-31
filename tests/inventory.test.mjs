import assert from "node:assert/strict";
import { test } from "node:test";

// Makes db.ts use a fresh in-memory database instead of the local .pglite folder.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;
delete process.env.GMAIL_USER;

const { sql } = await import("../src/lib/db.ts");
const {
  allMovements,
  applyShipStationCounts,
  listStock,
  productHistory,
  recordCount,
  recordMovement,
  setThreshold,
  syncShippedMovements,
} = await import("../src/lib/inventory.ts");
const rules = await import("../src/lib/inventory-rules.ts");
const { changeShipment, changeStatus, clearShipment } = await import("../src/lib/order-changes.ts");
const { getOrder } = await import("../src/lib/orders.ts");
const { saveLineBatches } = await import("../src/lib/batches.ts");
const { transaction } = await import("../src/lib/db.ts");

const stage = "production";
const by = "ops@example.test";

async function product(name, sku) {
  const [{ id }] = await sql("insert into products (app_stage, name, sku, price_cents) values ($1, $2, $3, 1000) returning id", [stage, name, sku]);
  return Number(id);
}

async function placeOrder(lines) {
  const [{ id }] = await sql("insert into orders (app_stage, company, contact_name) values ($1, 'Acme Labs', 'Dana') returning id", [stage]);
  for (const [productId, quantity] of lines) {
    await sql("insert into order_lines (order_id, product_id, product_name, quantity, unit_price_cents) values ($1, $2, 'X', $3, 1000)", [id, productId, quantity]);
  }
  return Number(id);
}

const onHand = async (productId) => (await listStock(stage)).find((item) => item.product_id === productId).on_hand;
const shippedRows = async (orderId) =>
  (await sql("select count(*)::int as n from inventory_movements m join order_lines l on l.id = m.order_line_id where l.order_id = $1", [orderId]))[0].n;
const ship = async (orderId, tracking = []) =>
  changeShipment(stage, await getOrder(stage, orderId), { carrier: "ups", shipped_on: "2026-12-30", tracking_numbers: tracking }, true, undefined, by);
const setStatus = async (orderId, status) => changeStatus(stage, await getOrder(stage, orderId), status, true, by);

test("migration 018 applies on PGlite and the ledger is append-only", async () => {
  const applied = await sql("select name from schema_migrations where name = '018_inventory_ledger.sql'");
  assert.equal(applied.length, 1);
  const id = await product("Ledger test", "LT-1");
  await recordMovement(stage, { productId: id, kind: "receive", quantity: 5, batchNumber: null, note: null }, by);
  await assert.rejects(sql("update inventory_movements set quantity = 6 where product_id = $1", [id]), /cannot be changed/);
  await assert.rejects(sql("delete from inventory_movements where product_id = $1", [id]), /cannot be changed/);
  await assert.rejects(
    sql("insert into inventory_movements (app_stage, product_id, quantity, kind, created_by) values ($1, $2, -1, 'receive', 'x')", [stage, id]),
    /inventory_movements_sign_check/,
  );
  await assert.rejects(
    sql("insert into inventory_movements (app_stage, product_id, quantity, kind, created_by) values ($1, $2, -1, 'shipped', 'x')", [stage, id]),
    /inventory_movements_line_check/,
  );
});

test("on hand is the sum of movements, and a count writes the difference once", async () => {
  const id = await product("BPC-157 10mg", "BPC-T");
  await recordMovement(stage, { productId: id, kind: "receive", quantity: 100, batchNumber: "b-101 ", note: "PO 7" }, by);
  await recordMovement(stage, { productId: id, kind: "damaged", quantity: -3, batchNumber: null, note: "Cracked vials" }, by);
  await recordMovement(stage, { productId: id, kind: "adjust", quantity: 2, batchNumber: null, note: null }, by);
  assert.equal(await onHand(id), 99);

  assert.deepEqual(await recordCount(stage, { productId: id, counted: 90, note: "Friday count" }, by), { adjustment: -9, onHand: 90 });
  assert.deepEqual(await recordCount(stage, { productId: id, counted: 90, note: null }, by), { adjustment: 0, onHand: 90 });
  assert.equal(await onHand(id), 90);

  const history = await productHistory(stage, id);
  assert.deepEqual(history.map((row) => [row.kind, row.quantity]), [["adjust", -9], ["adjust", 2], ["damaged", -3], ["receive", 100]]);
  assert.equal(history[3].batch_number, "B-101", "batch numbers are normalized like order batches");
  assert.match(history[0].note, /Counted 90 \(ledger had 99\)\. Friday count/);
  assert.equal(history[0].created_by, by);

  await assert.rejects(
    recordMovement(stage, { productId: id, kind: "receive", quantity: 1, batchNumber: "<bad>", note: null }, by),
    /batch number can use/,
  );
  await assert.rejects(recordMovement(stage, { productId: 999999, kind: "receive", quantity: 1, batchNumber: null, note: null }, by), /not found/);
});

test("shipping writes movements once per line, and undo, cancel and restore net them", async () => {
  const a = await product("Ship A", "SHIP-A");
  const b = await product("Ship B", "SHIP-B");
  await recordMovement(stage, { productId: a, kind: "receive", quantity: 50, batchNumber: null, note: null }, by);
  await recordMovement(stage, { productId: b, kind: "receive", quantity: 20, batchNumber: null, note: null }, by);
  const orderId = await placeOrder([[a, 10], [b, 4], [null, 7]]);

  await ship(orderId);
  assert.deepEqual([await onHand(a), await onHand(b)], [40, 16]);
  assert.equal(await shippedRows(orderId), 2, "a line without a product writes nothing");

  await ship(orderId, ["1Z999AA10123456784"]);
  await transaction((query) => syncShippedMovements(query, stage, orderId, by));
  assert.deepEqual([await onHand(a), await onHand(b)], [40, 16], "editing the shipment or syncing again changes nothing");
  assert.equal(await shippedRows(orderId), 2);

  await clearShipment(stage, orderId, by);
  assert.deepEqual([await onHand(a), await onHand(b)], [50, 20], "undo shipped reverses");
  await clearShipment(stage, orderId, by);
  assert.equal(await shippedRows(orderId), 4, "undo twice writes nothing more");

  await ship(orderId);
  assert.deepEqual([await onHand(a), await onHand(b)], [40, 16]);
  await setStatus(orderId, "cancelled");
  assert.deepEqual([await onHand(a), await onHand(b)], [50, 20], "cancelling after shipping reverses");
  await setStatus(orderId, "cancelled");
  await setStatus(orderId, "submitted");
  assert.deepEqual([await onHand(a), await onHand(b)], [40, 16], "restoring a still-shipped order applies them again");
  const history = await productHistory(stage, a);
  assert.match(history[1].note, /cancelled after shipping: reversed/);
  assert.equal(history[0].quantity, -10);
});

test("two ship requests at once write one set of movements", async () => {
  const a = await product("Race", "RACE-1");
  const orderId = await placeOrder([[a, 3]]);
  await Promise.all([ship(orderId), ship(orderId)]);
  assert.equal(await onHand(a), -3);
  assert.equal(await shippedRows(orderId), 1);
});

test("shipped movements follow batch numbers without changing the total", async () => {
  const a = await product("Batched", "BAT-1");
  const orderId = await placeOrder([[a, 10]]);
  const [{ id: lineId }] = await sql("select id from order_lines where order_id = $1", [orderId]);
  await ship(orderId);
  assert.equal(await onHand(a), -10);
  await transaction(async (query) => {
    await saveLineBatches(query, {
      stage,
      orderId,
      by,
      changes: [{ lineId: Number(lineId), entries: [{ number: "L-1", quantity: 6, color: null }], expected: [] }],
    });
    await syncShippedMovements(query, stage, orderId, by);
  });
  assert.equal(await onHand(a), -10);
  const rows = await allMovements(stage, a);
  const byBatch = new Map();
  for (const row of rows) byBatch.set(row.batch_number, (byBatch.get(row.batch_number) ?? 0) + row.quantity);
  assert.deepEqual(Object.fromEntries(byBatch), { "L-1": -6, null: -4 });
});

test("thresholds, hidden products and ShipStation counts", async () => {
  const a = await product("Thresh", "TH-1");
  assert.equal(await setThreshold(stage, a, 5), true);
  assert.equal(await setThreshold(stage, 999999, 5), false);
  let item = (await listStock(stage)).find((row) => row.product_id === a);
  assert.equal(item.low_stock_threshold, 5);
  assert.equal(item.hidden, null, "no hidden column yet");

  await sql("alter table products add column if not exists hidden boolean not null default false");
  await sql("update products set hidden = true where id = $1", [a]);
  item = (await listStock(stage)).find((row) => row.product_id === a);
  assert.equal(item.hidden, true, "hidden products stay in the ledger");

  await recordMovement(stage, { productId: a, kind: "receive", quantity: 8, batchNumber: null, note: null }, by);
  assert.deepEqual(await applyShipStationCounts(stage, [{ productId: a, onHand: 12 }], by), { written: 1 });
  assert.deepEqual(await applyShipStationCounts(stage, [{ productId: a, onHand: 12 }], by), { written: 0 });
  const last = (await productHistory(stage, a))[0];
  assert.equal(last.kind, "shipstation");
  assert.equal(last.quantity, 4);
  assert.equal(await onHand(a), 12);
});

test("ledger math: committed, available, low stock", () => {
  const order = (id, lines, extra = {}) => ({
    id, company: "A", contact_name: "B", contact_email: null, contact_phone: null, notes: null, status: "submitted",
    created_at: "2026-12-01T00:00:00Z", payment: null, shipment: null, ship_to: null,
    lines: lines.map(([product_id, quantity], index) => ({ id: id * 10 + index, product_id, product_name: "X", sku: null, unit: null, quantity, unit_price_cents: 100, batches: [] })),
    ...extra,
  });
  const orders = [
    order(1, [[1, 5], [1, 2], [2, 3]]),
    order(2, [[1, 4]], { shipment: { carrier: "ups", shipped_on: "2026-12-29", tracking_numbers: [] } }),
    order(3, [[1, 100]], { status: "cancelled" }),
    order(4, [[1, 1], [null, 9]]),
  ];
  const committed = rules.committedByProduct(orders);
  assert.deepEqual(committed.get(1), { units: 8, orders: 2 });
  assert.deepEqual(committed.get(2), { units: 3, orders: 1 });
  const items = [
    { product_id: 1, name: "One", sku: "ONE", unit: null, hidden: null, on_hand: 10, low_stock_threshold: 2, last_movement: null },
    { product_id: 2, name: "Two", sku: "TWO", unit: null, hidden: null, on_hand: 1, low_stock_threshold: null, last_movement: null },
  ];
  const [one, two] = rules.stockRows(items, committed);
  assert.deepEqual([one.available, one.low], [2, true], "at the threshold is low");
  assert.deepEqual([two.available, two.low], [-2, false]);
  assert.equal(rules.countAdjustment(10, 7), -3);
  assert.equal(rules.countAdjustment(-2, 0), 2);
});

test("order overview uses the Orders rules and Monday weeks", () => {
  assert.deepEqual(rules.periodStarts("2026-12-31"), { weekStart: "2026-12-28", monthStart: "2026-12-01" });
  assert.deepEqual(rules.periodStarts("2026-12-28"), { weekStart: "2026-12-28", monthStart: "2026-12-01" });
  assert.deepEqual(rules.periodStarts("2027-01-03"), { weekStart: "2026-12-28", monthStart: "2027-01-01" });
  const base = { company: "A", contact_name: "B", contact_email: null, contact_phone: null, notes: null, status: "submitted", created_at: "2026-12-01T00:00:00Z", ship_to: null };
  const line = (price) => [{ id: 1, product_id: 1, product_name: "X", sku: null, unit: null, quantity: 2, unit_price_cents: price, batches: [] }];
  const paid = (amount) => ({ method: "wire", paid_on: "2026-12-01", amount_cents: amount, due_cents: 2000, reference: null });
  const shipped = (day) => ({ carrier: "ups", shipped_on: day, tracking_numbers: [] });
  const overview = rules.orderOverview(
    [
      { ...base, id: 1, lines: line(1000), payment: null, shipment: null },
      { ...base, id: 2, lines: line(1000), payment: paid(2000), shipment: null },
      { ...base, id: 3, lines: line(1000), payment: paid(2000), shipment: shipped("2026-12-29") },
      { ...base, id: 4, lines: line(1000), payment: paid(500), shipment: shipped("2026-12-10") },
      { ...base, id: 5, lines: line(null), payment: null, shipment: null },
      { ...base, id: 6, lines: line(1000), payment: null, shipment: null, status: "cancelled" },
    ],
    "2026-12-31",
  );
  assert.deepEqual(overview.outstanding, { count: 4, cents: 6000, unpriced: 1 });
  assert.deepEqual(overview.unpaid, { count: 3, cents: 3500, unpriced: 1 });
  assert.deepEqual(overview.paidNotShipped, { count: 1, cents: 2000, unpriced: 0 });
  assert.deepEqual(overview.shippedWeek, { count: 1, cents: 2000, unpriced: 0 });
  assert.deepEqual(overview.shippedMonth, { count: 2, cents: 4000, unpriced: 0 });
});

test("shipped deltas are idempotent and reverse cleanly", () => {
  const lines = [{ id: 1, product_id: 9, quantity: 10, batches: [{ batch_id: 4, quantity: 6 }] }, { id: 2, product_id: null, quantity: 5, batches: [] }];
  const wanted = rules.wantedShipped(lines, true);
  const first = rules.shippedDeltas(wanted, new Map());
  assert.deepEqual(first, [
    { lineId: 1, productId: 9, batchId: null, quantity: -4 },
    { lineId: 1, productId: 9, batchId: 4, quantity: -6 },
  ]);
  const held = new Map(first.map((row) => [rules.shippedKey(row), row]));
  assert.deepEqual(rules.shippedDeltas(wanted, held), [], "applying again writes nothing");
  const reversed = rules.shippedDeltas(rules.wantedShipped(lines, false), held);
  assert.deepEqual(reversed.map((row) => row.quantity), [4, 6]);
});

test("sync plan matches SKUs case-insensitively and lists the rest", () => {
  const plan = rules.planSync(
    [
      { product_id: 1, name: "One", sku: "one-1", on_hand: 3 },
      { product_id: 2, name: "Two", sku: "DUP", on_hand: 0 },
      { product_id: 3, name: "Three", sku: "dup", on_hand: 0 },
      { product_id: 4, name: "Four", sku: "FOUR", on_hand: 1 },
      { product_id: 5, name: "No SKU", sku: null, on_hand: 0 },
    ],
    [
      { sku: "ONE-1", on_hand: 10, allocated: 2, available: 8, warehouses: ["Main"] },
      { sku: "DUP", on_hand: 1, allocated: 0, available: 1, warehouses: [] },
      { sku: "GHOST", on_hand: 4, allocated: 0, available: 4, warehouses: [] },
    ],
  );
  assert.deepEqual(plan.rows.map((row) => [row.product_id, row.shipstation.on_hand, row.ledger, row.difference]), [[1, 10, 3, 7]]);
  assert.deepEqual(plan.unmatched.map((row) => [row.sku, row.reason]), [["DUP", "ambiguous"], ["GHOST", "no_product"]]);
  assert.deepEqual(plan.missing.map((row) => row.sku), ["FOUR"]);
});

test("CSV export escapes text and keeps formulas out", () => {
  const csv = rules.ledgerCsv([
    { id: 1, product_id: 1, product_name: 'Vial, "big"', sku: "=HYPERLINK(1)", batch_number: null, quantity: -3, kind: "damaged", note: "line1\nline2", order_id: null, created_by: "a@b", created_at: "2026-12-30T10:00:00.000Z" },
  ]);
  const [header, row] = csv.trim().split("\r\n");
  assert.equal(header, "Date (UTC),Product,SKU,Batch,Quantity,Type,Order,Note,Admin");
  assert.equal(row, `2026-12-30T10:00:00.000Z,"Vial, ""big""",'=HYPERLINK(1),,-3,Damaged / sample,,"line1\nline2",a@b`);
});

test("movement input is checked", () => {
  assert.deepEqual(rules.parseMovement({ productId: 1, kind: "damaged", quantity: "4", note: "  sample  " }), {
    productId: 1, kind: "damaged", quantity: -4, batchNumber: null, note: "sample",
  });
  assert.deepEqual(rules.parseMovement({ productId: 1, kind: "adjust", quantity: -2 }).quantity, -2);
  assert.match(rules.parseMovement({ productId: 1, kind: "receive", quantity: -2 }).error, /between 1/);
  assert.match(rules.parseMovement({ productId: 1, kind: "adjust", quantity: 0 }).error, /zero/);
  assert.match(rules.parseMovement({ productId: 1, kind: "shipped", quantity: 1 }).error, /type/);
  assert.match(rules.parseMovement({ productId: 1, kind: "receive", quantity: 1.5 }).error, /whole number/);
});
