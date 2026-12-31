import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chicagoDate,
  dueCents,
  matchesFilter,
  matchesSearch,
  orderStanding,
  parsePayment,
  parseShipment,
  summarizeOrders,
  trackingUrl,
} from "../src/lib/order-status.ts";

const TODAY = "2026-12-31";
let nextId = 1;

function order(prices, extra = {}) {
  return {
    id: nextId++,
    company: "Acme Labs",
    contact_name: "Dana Reed",
    contact_email: "dana@example.com",
    contact_phone: null,
    notes: null,
    status: "submitted",
    created_at: "2026-12-30T18:00:00.000Z",
    lines: prices.map((price, index) => ({ id: index, quantity: 2, unit_price_cents: price, batches: [] })),
    payment: null,
    shipment: null,
    ...extra,
  };
}
const paid = (method, amount_cents, due_cents) => ({ method, paid_on: TODAY, amount_cents, due_cents, reference: null });
const shipped = (...tracking_numbers) => ({ carrier: "ups", shipped_on: TODAY, tracking_numbers });
const payment = (total, body) => parsePayment({ method: "wire", paidOn: TODAY, amountCents: total, ...body }, total, TODAY);

test("counts and dollars cover every combination, and cancelled orders only appear under All", () => {
  const standings = [
    order([5000]), // unpaid, 100.00
    order([5000], { payment: paid("wire", 4000, 10000) }), // owes 60.00
    order([5000], { payment: paid("wire", 10000, 10000) }), // paid, not shipped
    order([5000], { payment: paid("usdc", 9500, 9500), shipment: shipped("1Z1", "1Z2") }), // finished
    order([5000], { shipment: shipped() }), // shipped, unpaid, 100.00
    order([5000, null]), // price not set
    order([5000], { status: "cancelled", payment: paid("wire", 100, 10000) }),
  ].map(orderStanding);
  assert.deepEqual(summarizeOrders(standings), {
    counts: { outstanding: 5, unpaid: 4, paid: 2, "to-ship": 4, shipped: 2, "batch-missing": 2, all: 7 },
    owedCents: 26000,
    partlyPaid: 1,
    paidNotShipped: 1,
    owedUnknown: 1,
  });
  assert.equal(matchesFilter(standings[6], "outstanding"), false);
  assert.equal(matchesFilter(standings[6], "all"), true);
});

test("a missing price is unknown, never zero owed", () => {
  const standing = orderStanding(order([1000, null]));
  assert.equal(standing.totalCents, null);
  assert.equal(standing.owedCents, null);
  assert.equal(orderStanding(order([null], { payment: paid("wire", 5000, null) })).payment, "partial");
  assert.equal(orderStanding(order([null], { payment: paid("wire", 5000, 5000) })).payment, "paid");
});

test("crypto settles at the invoice's discounted total, wire does not", () => {
  assert.equal(dueCents(10010, "btc"), 9509); // 5% is 500.5, rounded up to 501
  assert.equal(dueCents(10010, "other"), 10010);
  assert.equal(payment(10000, { method: "usdt", amountCents: 9500 }).due_cents, 9500);
  assert.equal(orderStanding(order([5000], { payment: paid("usdt", 9499, 9500) })).owedCents, 1);
  assert.equal(orderStanding(order([5000], { payment: paid("wire", 9500, 10000) })).payment, "partial");
});

test("payments are checked", () => {
  assert.deepEqual(payment(10000, { reference: "  FT\n 12 " }), {
    method: "wire", paid_on: TODAY, amount_cents: 10000, due_cents: 10000, reference: "FT 12",
  });
  for (const body of [
    { method: "cash" }, { method: undefined },
    { amountCents: -1 }, { amountCents: 10.5 }, { amountCents: "100" }, { amountCents: null }, { amountCents: NaN },
    { amountCents: 0 }, { amountCents: 1e13 },
    { paidOn: "2026-02-30" }, { paidOn: "2027-01-01" }, { paidOn: "1999-01-01" }, { paidOn: "" }, { paidOn: 5 },
    { reference: "x".repeat(201) }, { reference: {} },
  ]) {
    assert.ok("error" in payment(10000, body), JSON.stringify(body));
  }
  assert.equal(payment(0, {}).due_cents, 0);
  assert.equal(parsePayment({ method: "wire", paidOn: TODAY, amountCents: 500 }, null, TODAY).due_cents, null);
  assert.equal(parsePayment({ method: "btc", paidOn: TODAY, amountCents: 500, paidInFull: true }, null, TODAY).due_cents, 500);
  assert.equal(payment(10000, { amountCents: 1, paidInFull: true }).due_cents, 10000);
});

test("shipments are checked and tracking numbers cleaned", () => {
  const ship = (body) => parseShipment({ carrier: "usps", shippedOn: TODAY, trackingNumbers: [], ...body }, TODAY);
  assert.deepEqual(ship({}).tracking_numbers, []);
  assert.deepEqual(ship({ trackingNumbers: ["9400 1000 0000", " ", "940010000000", "ab-1"] }).tracking_numbers, ["940010000000", "ab-1"]);
  assert.deepEqual(ship({ carrier: "other", trackingNumbers: ["PRO  12 3"] }).tracking_numbers, ["PRO 12 3"]);
  for (const body of [
    { carrier: "dog" }, { shippedOn: "2027-01-01" }, { trackingNumbers: "1Z" }, { trackingNumbers: [5] },
    { trackingNumbers: ["https://evil.example/x"] }, { trackingNumbers: ["<b>"] },
    { trackingNumbers: ["1".repeat(61)] }, { trackingNumbers: Array(21).fill("1") },
  ]) {
    assert.ok("error" in ship(body), JSON.stringify(body));
  }
});

test("tracking links come from the fixed list with the number encoded", () => {
  assert.equal(trackingUrl("ups", "1Z/9 a&b"), "https://www.ups.com/track?tracknum=1Z%2F9%20a%26b");
  assert.equal(trackingUrl("other", "123"), null);
});

test("search finds company, contact, order number and tracking number", () => {
  const target = order([100], { id: 12, contact_phone: "(312) 555-0141", shipment: shipped("1Z999AA10123456784") });
  for (const query of ["", "acme", "REED", "dana@", "12", "#12", "order 12", "1z 999 aa1", "56784", "312-555", "3125550141"]) {
    assert.ok(matchesSearch(target, query), query);
  }
  for (const query of ["1", "4", "#4", "312", "678", "13", "nobody"]) assert.ok(!matchesSearch(target, query), query);
});

test("today is the date in Chicago", () => {
  assert.equal(chicagoDate(new Date("2027-01-01T05:59:00Z")), "2026-12-31");
  assert.equal(chicagoDate(new Date("2027-01-01T06:00:00Z")), "2027-01-01");
});
