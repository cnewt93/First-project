import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { WIRE_FIELDS, buildPaymentMethods } from "../src/lib/payment-methods.ts";
import { invoicePdf } from "../src/lib/pdf.ts";

const order = (lineCount, extra = {}) => ({
  id: 1,
  company: "Example Company",
  contact_name: "Example Contact",
  contact_email: null,
  contact_phone: null,
  notes: null,
  status: "submitted",
  created_at: "2026-01-01T12:00:00.000Z",
  lines: Array.from({ length: lineCount }, (_, index) => ({
    id: index,
    product_id: index,
    product_name: `Example product ${index}`,
    sku: `EX-${index}`,
    unit: null,
    quantity: 1,
    unit_price_cents: 1001,
  })),
  ...extra,
});
const methods = (value, additionalInstructions = "") =>
  buildPaymentMethods(
    { wire: Object.fromEntries(WIRE_FIELDS.map((field) => [field.key, value(field)])), additionalInstructions },
    1001,
  );
const pageCount = async (bytes) => (await PDFDocument.load(bytes)).getPageCount();

test("characters the PDF fonts lack do not break the invoice", async () => {
  const text = "Łódź 東京 \u{1F600}\ttab";
  const bytes = await invoicePdf(order(1, { company: text, notes: text }), methods(() => text, text));
  assert.equal(await pageCount(bytes), 1);
});

test("wire details taller than a page continue on further pages", async () => {
  const tall = methods((field) => (field.multiline ? "x\n".repeat(field.maxLength / 2) : "x"));
  assert.ok((await pageCount(await invoicePdf(order(1), tall))) > 3);
});

test("a one-page invoice stays on one page", async () => {
  assert.equal(await pageCount(await invoicePdf(order(5), methods(() => "Example"))), 1);
});
