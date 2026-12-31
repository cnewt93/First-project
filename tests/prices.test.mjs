import assert from "node:assert/strict";
import { test } from "node:test";

// Makes db.ts use a fresh in-memory database instead of the local .pglite folder.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;

const { sql } = await import("../src/lib/db.ts");
const { listCustomerPrices, savePrices } = await import("../src/lib/prices.ts");

const stage = "production";
const customer = "customer:11111111-1111-4111-8111-111111111111";
const other = "customer:22222222-2222-4222-8222-222222222222";

for (const [sub, status] of [[customer, "approved"], [other, "approved"], ["customer:pending", "pending"]]) {
  await sql("insert into access_accounts (app_stage, viewer_sub, status) values ($1, $2, $3)", [stage, sub, status]);
}
const products = await sql("select id, price_cents from products where app_stage = $1 order by id limit 3", [stage]);
const [first, second, third] = products.map((row) => ({ id: Number(row.id), cents: Number(row.price_cents) }));

const save = (viewerSub, ...changes) =>
  savePrices({
    stage,
    viewerSub,
    changes: changes.map(([productId, priceCents, expectedCents]) => ({ productId, priceCents, expectedCents })),
  });
const customPrices = async (sub) => Object.fromEntries(await listCustomerPrices(stage, sub));
const catalogPrice = async (id) => (await sql("select price_cents from products where id = $1", [id]))[0].price_cents;

test("custom prices are set for one customer, and a blank returns to the catalog", async () => {
  assert.deepEqual(await save(customer, [first.id, 7000, null], [second.id, 0, null]), { status: "saved" });
  assert.deepEqual(await customPrices(customer), { [first.id]: 7000, [second.id]: 0 });
  assert.deepEqual(await customPrices(other), {});
  assert.deepEqual(await save(customer, [second.id, null, 0]), { status: "saved" });
  assert.deepEqual(await customPrices(customer), { [first.id]: 7000 });
});

test("a catalog change leaves custom prices alone", async () => {
  assert.deepEqual(await save(null, [first.id, 8500, first.cents]), { status: "saved" });
  assert.equal(await catalogPrice(first.id), 8500);
  assert.deepEqual(await customPrices(customer), { [first.id]: 7000 });
});

test("one stale price refuses the whole save", async () => {
  assert.deepEqual(await save(customer, [first.id, 6000, 9999], [second.id, 5000, null]), {
    status: "conflict",
    conflicts: [{ productId: first.id, currentCents: 7000 }],
  });
  assert.deepEqual(await customPrices(customer), { [first.id]: 7000 });
  assert.equal((await save(null, [third.id, 1, 2], [second.id, 1, second.cents])).status, "conflict");
  assert.equal(await catalogPrice(second.id), second.cents);
});

test("repeating a save that already landed is not a conflict", async () => {
  assert.deepEqual(await save(customer, [third.id, 4000, null]), { status: "saved" });
  assert.deepEqual(await save(customer, [third.id, 4000, null]), { status: "saved" });
});

test("unknown products and unapproved accounts save nothing", async () => {
  assert.deepEqual(await save(null, [second.id, 1, second.cents], [999999, 1, null]), {
    status: "unknown-products",
    productIds: [999999],
  });
  assert.equal(await catalogPrice(second.id), second.cents);
  assert.deepEqual(await save("customer:pending", [second.id, 1, null]), { status: "unknown-account" });
  assert.deepEqual(await customPrices("customer:pending"), {});
});
