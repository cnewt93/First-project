import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { test } from "node:test";
import {
  batchNumberMatches,
  describeBatches,
  parseColor,
  parseLineBatches,
  sameBatches,
  summarizeBatches,
} from "../src/lib/batch-rules.ts";
import { matchesFilter, matchesSearch, orderStanding } from "../src/lib/order-status.ts";
import { fulfillmentPdf } from "../src/lib/pdf.ts";

const batch = (batch_id, batch_number, quantity, lid_crimp_color = null) => ({ batch_id, batch_number, quantity, lid_crimp_color });
const order = (id, lines, extra = {}) => ({
  id,
  company: "Acme Labs",
  contact_name: "Dana Reed",
  contact_email: null,
  contact_phone: null,
  notes: null,
  status: "submitted",
  created_at: `2026-12-0${id}T18:00:00.000Z`,
  lines: lines.map((batches, index) => ({
    id: index + 1, product_id: 1, product_name: "Example", sku: "EX", unit: null, quantity: 10, unit_price_cents: 100, batches,
  })),
  payment: null,
  shipment: { carrier: "ups", shipped_on: "2026-12-10", tracking_numbers: [] },
  ...extra,
});
const parse = (entries, extra = {}) => parseLineBatches([{ lineId: 1, entries, expected: [], ...extra }]);

test("batch numbers are cleaned, so one batch typed two ways is one batch", () => {
  assert.deepEqual(parse([{ number: "  bp-26/1.a  02 ", quantity: 4, color: "  Green lid /  silver crimp " }])[0].entries, [
    { number: "BP-26/1.A 02", quantity: 4, color: "Green lid / silver crimp" },
  ]);
  assert.ok("error" in parse([{ number: "b-1", quantity: 1 }, { number: "B-1 ", quantity: 1 }]));
});

test("bad batches are refused", () => {
  for (const number of ["", " ", "-1", "B_1", "B#1", "<b>", "Б1", "B".repeat(41), 5, null, undefined]) {
    assert.ok("error" in parse([{ number, quantity: 1 }]), String(number));
  }
  for (const quantity of [0, -1, 1.5, "1", null, NaN, 1e20]) assert.ok("error" in parse([{ number: "B1", quantity }]), String(quantity));
  for (const color of ["x".repeat(41), 5, {}]) assert.ok("error" in parse([{ number: "B1", quantity: 1, color }]));
  assert.ok("error" in parse(Array.from({ length: 21 }, (_, index) => ({ number: `B${index}`, quantity: 1 }))));
  assert.ok("error" in parse([], { expected: undefined }));
  assert.ok("error" in parseLineBatches([{ lineId: 1, entries: [], expected: [] }, { lineId: 1, entries: [], expected: [] }]));
  for (const body of [undefined, null, {}, [], [null], [{ lineId: "1", entries: [], expected: [] }]]) assert.ok("error" in parseLineBatches(body));
  assert.deepEqual(parseColor("  "), { color: null });
});

test("batches compare by number and quantity, in any order", () => {
  assert.ok(sameBatches([{ number: "A", quantity: 1 }, { number: "B", quantity: 2 }], [{ number: "B", quantity: 2 }, { number: "A", quantity: 1 }]));
  assert.ok(!sameBatches([{ number: "A", quantity: 1 }], [{ number: "A", quantity: 2 }]));
});

test("a shipped order with any line lacking a batch is labelled, others are not", () => {
  const missing = (value) => matchesFilter(orderStanding(value), "batch-missing");
  assert.ok(missing(order(1, [[batch(1, "B-1", 10)], []])));
  assert.ok(!missing(order(1, [[batch(1, "B-1", 10)]])));
  assert.ok(!missing(order(1, [[]], { shipment: null })));
  assert.ok(!missing(order(1, [[]], { status: "cancelled" })));
});

test("batch search ignores punctuation, and short text only finds an exact number", () => {
  for (const query of ["BP-2601", "bp2601", "bp 26", "601"]) assert.ok(batchNumberMatches("BP-2601", query), query);
  for (const query of ["", "-", "BP", "26", "BP-2602"]) assert.ok(!batchNumberMatches("BP-2601", query), query);
  assert.ok(batchNumberMatches("7", "7"));
  assert.ok(matchesSearch(order(1, [[batch(1, "BP-2601", 10)]]), "bp-2601"));
});

test("batch totals add up over orders, and leave out cancelled ones", () => {
  const record = { id: 1, product_id: 1, product_name: "Example", sku: "EX", batch_number: "B-1", lid_crimp_color: "Green" };
  const [used, unused] = summarizeBatches(
    [record, { ...record, id: 2 }],
    [
      order(1, [[batch(1, "B-1", 3)], [batch(1, "B-1", 4)]]),
      order(2, [[batch(1, "B-1", 5)]], { shipment: null }),
      order(3, [[batch(1, "B-1", 6)]], { status: "cancelled" }),
    ],
  );
  assert.deepEqual(used.uses.map((use) => [use.order.id, use.quantity, use.cancelled]), [[1, 7, false], [2, 5, false], [3, 6, true]]);
  assert.deepEqual([used.shippedQuantity, used.waitingQuantity], [7, 5]);
  assert.deepEqual([used.firstOrder, used.lastOrder], ["2026-12-01T18:00:00.000Z", "2026-12-02T18:00:00.000Z"]);
  assert.deepEqual([unused.uses.length, unused.shippedQuantity, unused.firstOrder], [0, 0, null]);
  assert.equal(describeBatches([batch(1, "B-1", 3, "Green"), batch(2, "B-2", 1)]), "B-1 (Green) × 3, B-2 (Color not set) × 1");
});

function pdfText(bytes) {
  const raw = Buffer.from(bytes);
  let text = "";
  for (let at = raw.indexOf("stream\n"); at !== -1; at = raw.indexOf("stream\n", at + 7)) {
    if (raw.subarray(at - 3, at).toString() === "end") continue;
    try {
      const content = inflateSync(raw.subarray(at + 7, raw.indexOf("endstream", at))).toString("latin1");
      for (const [, hex] of content.matchAll(/<([0-9A-F]+)> Tj/g)) text += `${Buffer.from(hex, "hex").toString("latin1")}\n`;
    } catch {
      // Not a compressed text stream.
    }
  }
  return text;
}

test("the fulfillment form prints each batch, its color and quantity", async () => {
  const text = pdfText(await fulfillmentPdf(order(1, [[batch(1, "BP-1", 6, "Green lid / silver crimp"), batch(2, "BP-2", 4)], []])));
  assert.match(text, /Batch BP-1 .* Lid\/crimp: Green lid \/ silver crimp .* Qty 6/);
  assert.match(text, /Batch BP-2 .* Lid\/crimp: color not set .* Qty 4/);
  assert.match(text, /Batch: not recorded/);
});

test("the fulfillment form shows when the order was submitted in Central time", async () => {
  const text = pdfText(await fulfillmentPdf(order(1, [[]], { created_at: "2026-12-30T21:10:00.000Z" })));
  assert.match(text, /^Submitted: Dec 30, 2026, 3:10 PM CT$/m);
});

test("characters the PDF fonts lack do not break the fulfillment form", async () => {
  await fulfillmentPdf(order(1, [[batch(1, "BP-1", 10, "Зелёный \u{1F600}")]]));
});
