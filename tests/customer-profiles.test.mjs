import assert from "node:assert/strict";
import { test } from "node:test";

// Makes db.ts use a fresh in-memory database instead of the local .pglite folder.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;

const { sql } = await import("../src/lib/db.ts");
const { parseAddress, shipToLines, MAX_ADDRESSES } = await import("../src/lib/address-format.ts");
const addresses = await import("../src/lib/addresses.ts");
const { getOrder, listOrdersSubmittedBy } = await import("../src/lib/orders.ts");
const { fulfillmentPdf, invoicePdf } = await import("../src/lib/pdf.ts");
const { WIRE_FIELDS, buildPaymentMethods } = await import("../src/lib/payment-methods.ts");
const { PDFDocument } = await import("pdf-lib");

const stage = "production";
const alice = "customer:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const bob = "customer:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
for (const [sub, email] of [[alice, "a@example.com"], [bob, "b@example.com"]]) {
  await sql(
    "insert into customer_accounts (viewer_sub, app_stage, email, password_hash) values ($1, $2, $3, 'x')",
    [sub, stage, email],
  );
}

const body = (extra = {}) => ({
  label: "Warehouse",
  recipient: "Receiving Dock",
  company: "Example Co",
  line1: "100 Main St",
  line2: "Suite 5",
  city: "Austin",
  region: "TX",
  postalCode: "78701",
  country: "United States",
  phone: "555-0100",
  deliveryNotes: "Dock B, 8-4",
  ...extra,
});
const parsed = (extra) => {
  const result = parseAddress(body(extra));
  assert.ok("address" in result, JSON.stringify(result));
  return result.address;
};

test("addresses are checked on the server", () => {
  assert.deepEqual(parseAddress(body({ recipient: "  " })), { error: "Recipient is required." });
  assert.deepEqual(parseAddress(body({ line1: "x".repeat(201) })), { error: "Street address can be at most 200 characters." });
  assert.deepEqual(parseAddress(body({ city: 5 })), { error: "City must be text." });
  assert.deepEqual(parseAddress(body({ postalCode: "" })), { error: "A United States address needs a state and ZIP code." });
  assert.equal(parsed({ country: "Canada", region: "", postalCode: "" }).region, null);
  assert.equal(parsed({ line2: "", deliveryNotes: " " }).line2, null);
  assert.deepEqual(shipToLines(parsed({ company: "" })), [
    "Receiving Dock",
    "100 Main St",
    "Suite 5",
    "Austin, TX 78701",
    "United States",
    "555-0100",
  ]);
});

test("the first address is the default, and only one address is ever the default", async () => {
  const first = await addresses.createAddress(stage, alice, parsed(), false);
  const second = await addresses.createAddress(stage, alice, parsed({ label: "Office" }), true);
  assert.equal(first.is_default, true);
  assert.equal(second.is_default, true);
  let list = await addresses.listAddresses(stage, alice);
  assert.deepEqual(list.map((a) => [a.id, a.is_default]), [[second.id, true], [first.id, false]]);

  assert.equal(await addresses.setDefaultAddress(stage, alice, first.id), true);
  list = await addresses.listAddresses(stage, alice);
  assert.deepEqual(list.filter((a) => a.is_default).map((a) => a.id), [first.id]);

  assert.equal(await addresses.deleteAddress(stage, alice, first.id), true);
  list = await addresses.listAddresses(stage, alice);
  assert.deepEqual(list.map((a) => [a.id, a.is_default]), [[second.id, true]]);
});

test("another customer, or another stage, cannot read or change an address", async () => {
  const [mine] = await addresses.listAddresses(stage, alice);
  assert.equal(await addresses.getAddress(stage, bob, mine.id), null);
  assert.equal(await addresses.getAddress("preview", alice, mine.id), null);
  assert.equal(await addresses.updateAddress(stage, bob, mine.id, parsed({ city: "Elsewhere" })), null);
  assert.equal(await addresses.setDefaultAddress(stage, bob, mine.id), false);
  assert.equal(await addresses.deleteAddress(stage, bob, mine.id), false);
  assert.equal((await addresses.getAddress(stage, alice, mine.id)).city, "Austin");
  assert.deepEqual(await addresses.listAddresses(stage, bob), []);
});

test(`a customer can save at most ${MAX_ADDRESSES} addresses`, async () => {
  for (let index = 0; index < MAX_ADDRESSES; index += 1) {
    await addresses.createAddress(stage, bob, parsed({ label: `Bob ${index}` }), false);
  }
  assert.equal(await addresses.createAddress(stage, bob, parsed(), false), "full");
  assert.equal((await addresses.listAddresses(stage, bob)).length, MAX_ADDRESSES);
});

async function placeOrder(sub, address) {
  const rows = await sql(
    `with placed as (
       insert into orders (app_stage, company, contact_name, submitted_by) values ($1, 'Example Co', 'Alice', $2) returning id
     ), ship_to as (
       insert into order_ship_to (order_id, ${addresses.SHIP_TO_COLUMNS})
       select id, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14 from placed where $3::boolean
     )
     select id from placed`,
    [stage, sub, address !== null, ...(address ? addresses.shipToValues(address) : Array(11).fill(null))],
  );
  const id = Number(rows[0].id);
  await sql("insert into order_lines (order_id, product_name, quantity, unit_price_cents) values ($1, 'Example', 2, 1250)", [id]);
  return id;
}

test("an order keeps the address it was placed with", async () => {
  const [saved] = await addresses.listAddresses(stage, alice);
  const orderId = await placeOrder(alice, saved);
  await addresses.updateAddress(stage, alice, saved.id, parsed({ line1: "9 New Rd" }));
  assert.equal((await getOrder(stage, orderId)).ship_to.line1, "100 Main St");
  await addresses.deleteAddress(stage, alice, saved.id);
  assert.equal((await getOrder(stage, orderId)).ship_to.recipient, "Receiving Dock");

  const bare = await placeOrder(alice, null);
  assert.equal((await getOrder(stage, bare)).ship_to, null);
});

test("order history lists only the customer's own orders, newest first", async () => {
  const bobOrder = await placeOrder(bob, null);
  const mine = await listOrdersSubmittedBy(stage, alice, 50);
  assert.ok(mine.length >= 2);
  assert.ok(mine.every((order) => order.id !== bobOrder));
  assert.deepEqual(mine.map((order) => order.id), [...mine.map((order) => order.id)].sort((a, b) => b - a));
  assert.deepEqual((await listOrdersSubmittedBy(stage, bob, 50)).map((order) => order.id), [bobOrder]);
  assert.equal(mine[0].lines[0].unit_price_cents, 1250);
  assert.deepEqual(await listOrdersSubmittedBy("preview", alice, 50), []);
});

test("invoice and fulfillment PDFs print with and without a ship-to address", async () => {
  const methods = buildPaymentMethods(
    { wire: Object.fromEntries(WIRE_FIELDS.map((field) => [field.key, "Example"])), additionalInstructions: "" },
    2500,
  );
  const [withAddress, without] = (await listOrdersSubmittedBy(stage, alice, 50)).sort((a, b) => (a.ship_to ? -1 : 1) - (b.ship_to ? -1 : 1));
  assert.ok(withAddress.ship_to && !without.ship_to);
  const odd = { ...withAddress, ship_to: { ...withAddress.ship_to, line1: "Łódź 東京 ".repeat(20), delivery_notes: "x ".repeat(240) } };
  for (const order of [withAddress, without]) {
    assert.equal((await PDFDocument.load(await invoicePdf(order, methods))).getPageCount(), 1);
    assert.equal((await PDFDocument.load(await fulfillmentPdf(order))).getPageCount(), 1);
  }
  // Characters the PDF fonts lack, and the longest text allowed, still print.
  assert.ok((await PDFDocument.load(await invoicePdf(odd, methods))).getPageCount() >= 1);
  assert.ok((await PDFDocument.load(await fulfillmentPdf(odd))).getPageCount() >= 1);
});
