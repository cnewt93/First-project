import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// Makes db.ts use a fresh in-memory database instead of the local .pglite folder.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;

const { sql } = await import("../src/lib/db.ts");
const { listProducts, setProductHidden } = await import("../src/lib/catalog.ts");
const { listProductsForViewer } = await import("../src/lib/prices.ts");
const coas = await import("../src/lib/coas.ts");
const { getOrder } = await import("../src/lib/orders.ts");

const stage = "production";
const sub = "customer:dddddddd-0000-4000-8000-000000000004";
const customer = { kind: "customer", sub, stage, name: "Test customer", email: "test@example.com", simulated: false };
await sql("insert into access_accounts (app_stage, viewer_sub, status) values ($1, $2, 'approved')", [stage, sub]);

// sql() runs one statement at a time, and no statement in this file holds a semicolon.
const statements = (await readFile("migrations/017_hidden_products_retail.sql", "utf8"))
  .split(";\n")
  .filter((part) => part.replace(/--.*$/gm, "").trim() !== "");
const runMigration = async () => {
  for (const statement of statements) await sql(statement);
};
const count = async (where = "true") =>
  Number((await sql(`select count(*) as n from products where app_stage = $1 and ${where}`, [stage]))[0].n);

test("the retail migration adds each product once, hidden and without a price", async () => {
  const added = await count("sku = 'ADAM-10'");
  assert.equal(added, 1);
  assert.equal(await count("hidden and price_cents is not null"), 0);
  const before = await count();
  await runMigration();
  await runMigration();
  assert.equal(await count(), before);
});

test("a product an admin already added under another spelling or SKU is not added again", async () => {
  await sql("delete from products where app_stage = $1 and sku in ('NSX-10', 'BACT-30', 'CAP-TESO')", [stage]);
  await sql(
    `insert into products (app_stage, name, sku) values
       ($1, 'n acetyl semax-amidate 10 MG', null),
       ($1, 'Bact. water 30 ml', null),
       ($1, 'Teso caps', 'cap-teso')`,
    [stage],
  );
  const before = await count();
  await runMigration();
  assert.equal(await count(), before);
});

test("hidden products leave the customer catalog, order list and COAs, and stay in admin", async () => {
  const product = (await listProducts(stage)).find((item) => !item.hidden);
  const coaId = (
    await coas.createCoa({
      stage,
      productId: product.id,
      fileName: "sample.pdf",
      content: Buffer.from("%PDF-1.4\n% SAMPLE FOR TESTING ONLY\n%%EOF\n"),
      details: { coaDate: "2026-12-01", lot: null, laboratory: null, visibility: "all", accountIds: [] },
    })
  ).id;
  const placed = await sql(
    "insert into orders (app_stage, company, contact_name, submitted_by) values ($1, 'Lab', 'Pat', $2) returning id",
    [stage, sub],
  );
  const orderId = Number(placed[0].id);
  await sql(
    "insert into order_lines (order_id, product_id, product_name, sku, quantity, unit_price_cents) values ($1, $2, $3, $4, 2, 5000)",
    [orderId, product.id, product.name, product.sku],
  );

  const ids = async () => (await listProductsForViewer(customer, stage)).map((item) => item.id);
  assert.ok((await ids()).includes(product.id));
  assert.equal((await coas.listCoasForViewer(stage, sub))[product.id]?.length, 1);

  assert.equal(await setProductHidden(stage, product.id, true), true);
  assert.equal((await ids()).includes(product.id), false);
  assert.equal((await coas.listCoasForViewer(stage, sub))[product.id], undefined);
  assert.equal(await coas.coaFileForViewer(stage, coaId, sub), null);
  assert.notEqual(await coas.coaFileForViewer(stage, coaId, null), null);
  assert.equal((await coas.listCoasForViewer(stage, null))[product.id]?.length, 1);
  assert.equal((await listProducts(stage)).find((item) => item.id === product.id)?.hidden, true);

  const order = await getOrder(stage, orderId);
  assert.equal(order?.lines[0].product_name, product.name);
  assert.equal(order?.lines[0].unit_price_cents, 5000);

  assert.equal(await setProductHidden(stage, product.id, false), true);
  assert.ok((await ids()).includes(product.id));
  assert.equal(await setProductHidden(stage, 999999, true), false);
});
