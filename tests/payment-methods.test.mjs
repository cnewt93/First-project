import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WIRE_FIELDS,
  buildPaymentMethods,
  cryptoAmounts,
  parsePaymentChanges,
} from "../src/lib/payment-methods.ts";

const blankWire = Object.fromEntries(WIRE_FIELDS.map((field) => [field.key, ""]));
const settings = (wire = {}, additionalInstructions = "") => ({
  wire: { ...blankWire, ...wire },
  additionalInstructions,
});

test("the crypto discount is 5%, rounded half up to the cent", () => {
  for (const [total, discount, cryptoTotal] of [
    [0, 0, 0],
    [9, 0, 9], // 0.45
    [10, 1, 9], // 0.5
    [11, 1, 10], // 0.55
    [29, 1, 28], // 1.45
    [30, 2, 28], // 1.5
    [10000, 500, 9500],
    [10009, 500, 9509], // 500.45
    [10010, 501, 9509], // 500.5
    [1e15, 5e13, 95e13], // the largest order the form accepts
  ]) {
    assert.deepEqual(cryptoAmounts(total), { discountCents: discount, cryptoTotalCents: cryptoTotal });
  }
  for (const total of [-1, 10.5, NaN, Infinity]) assert.throws(() => cryptoAmounts(total), RangeError);
});

test("amounts are shown beside crypto, and left out when prices are not set", () => {
  const priced = buildPaymentMethods(settings(), 10010).crypto;
  assert.equal(priced.title, "Cryptocurrency (save 5%)");
  assert.deepEqual(priced.currencies, ["USDC (ERC-20)", "USDT (ERC-20)", "BTC"]);
  assert.equal(priced.walletNote, "Wallet address provided upon request.");
  assert.deepEqual(priced.savings.rows.map((row) => row.amount), ["$100.10", "-$5.01", "$95.09"]);
  assert.match(priced.savings.note, /Not applied/);

  const unpriced = buildPaymentMethods(settings(), null).crypto;
  assert.equal(unpriced.savings, null);
  assert.deepEqual(unpriced.currencies, priced.currencies);
});

test("only filled-in wire fields appear, and no wire block without any", () => {
  assert.equal(buildPaymentMethods(settings({ bank_name: "  " }), 100).wire, null);
  assert.deepEqual(
    buildPaymentMethods(settings({ account_number: "000123", bank_name: "Example Bank" }), 100).wire.rows,
    [
      { label: "Bank name", value: "Example Bank" },
      { label: "Account number", value: "000123" },
    ],
  );
});

test("existing free text stays separate from the wire fields", () => {
  const methods = buildPaymentMethods(settings({}, "Routing: call us\nSecond line"), 100);
  assert.equal(methods.wire, null);
  assert.deepEqual(methods.additional, {
    title: "Additional payment instructions",
    text: "Routing: call us\nSecond line",
  });
});

test("saving keeps leading zeros and changes only the fields that were sent", () => {
  assert.deepEqual(
    parsePaymentChanges({ wire: { account_number: " 000123 ", routing_number: "000000000", swift_bic: "" } }),
    { wire: { account_number: "000123", routing_number: "000000000", swift_bic: null } },
  );
  assert.deepEqual(parsePaymentChanges({ paymentDetails: "a\r\n  b\u0000" }), {
    wire: {},
    additionalInstructions: "a\n  b",
  });
  assert.deepEqual(parsePaymentChanges({}), { wire: {} });
});

test("bad values are refused with the field named, not cut or converted", () => {
  for (const field of WIRE_FIELDS) {
    const { error } = parsePaymentChanges({ wire: { [field.key]: "1".repeat(field.maxLength + 1) } });
    assert.equal(error, `${field.label} can have at most ${field.maxLength} characters.`);
  }
  assert.match(parsePaymentChanges({ wire: { account_number: 123 } }).error, /Account number must be text/);
  assert.match(parsePaymentChanges({ wire: { routing_number: "12345678" } }).error, /9 digits/);
  assert.match(parsePaymentChanges({ wire: { swift_bic: "FAKEUS0" } }).error, /8 or 11/);
  assert.match(parsePaymentChanges({ wire: { bank_name: "東京" } }).error, /Bank name can use Latin letters only/);
  assert.equal(parsePaymentChanges({ wire: { bank_name: "Łódź & Zürich, no. 1" } }).wire.bank_name, "Łódź & Zürich, no. 1");
  assert.match(parsePaymentChanges({ wire: [] }).error, /object/);
  assert.match(parsePaymentChanges({ paymentDetails: "x".repeat(4001) }).error, /4000/);
});
