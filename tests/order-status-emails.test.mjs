import assert from "node:assert/strict";
import { test } from "node:test";

// Makes db.ts use a fresh in-memory database instead of the local .pglite folder.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;
delete process.env.APP_BASE_URL;
// Placeholder values: every send below goes to a fake sender, never to a mail server.
process.env.GMAIL_USER = "sender@example.test";
process.env.GMAIL_APP_PASSWORD = "not-a-password";

const { sql } = await import("../src/lib/db.ts");
const { changePayment, changeShipment, changeStatus } = await import("../src/lib/order-changes.ts");
const { deliverStatusEmail, listOrderEmails } = await import("../src/lib/order-emails.ts");
const { clearOrderRecord, getOrder } = await import("../src/lib/orders.ts");
const { setStatusEmails, statusEmailsOn, unsubscribeTarget, maskEmail } = await import("../src/lib/email-preferences.ts");
const { renderStatusEmail, escapeHtml } = await import("../src/lib/status-email.ts");

const stage = "production";
const alice = "customer:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const bob = "customer:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const hostile = `<script>alert("x")</script> & Co'\r\nBcc: evil@example.com`;
for (const [sub, email] of [[alice, "alice@example.com"], [bob, "bob@example.com"]]) {
  await sql("insert into customer_accounts (viewer_sub, app_stage, email, password_hash) values ($1, $2, $3, 'x')", [sub, stage, email]);
}

async function placeOrder({ submittedBy = alice, contactEmail = "typed@example.com", company = hostile, orderStage = stage } = {}) {
  const [{ id }] = await sql(
    `insert into orders (app_stage, company, contact_name, contact_email, submitted_by)
     values ($1, $2, 'Pat <b>Buyer</b>', $3, $4) returning id`,
    [orderStage, company, contactEmail, submittedBy],
  );
  await sql(
    `insert into order_lines (order_id, product_name, sku, quantity, unit_price_cents)
     values ($1, 'BPC-157 <img src=x onerror=alert(1)>', 'BPC-10', 2, 5000), ($1, 'TB-500', null, 1, 10000)`,
    [id],
  );
  return Number(id);
}

const outbox = [];
const fakeSend = async (mail) => {
  outbox.push(mail);
  return "sent";
};

async function deliver(saved) {
  if (saved?.email) await deliverStatusEmail(saved.email, fakeSend);
  return saved?.email ?? null;
}

const load = async (id, orderStage = stage) => (await getOrder(orderStage, id));
const pay = async (id, amountCents, quiet = false) =>
  deliver(await changePayment(stage, await load(id), { method: "wire", paid_on: "2026-12-30", amount_cents: amountCents, due_cents: 20000, reference: "INTERNAL-REF-9" }, quiet));
const ship = async (id, trackingNumbers, quiet = false, carrier = "ups") =>
  deliver(await changeShipment(stage, await load(id), { carrier, shipped_on: "2026-12-30", tracking_numbers: trackingNumbers }, quiet));
const setStatus = async (id, status, quiet = false) => deliver(await changeStatus(stage, await load(id), status, quiet));
const history = async (id) => ((await listOrderEmails(stage))[id] ?? []).map((row) => `${row.event}:${row.status}${row.reason ? `:${row.reason}` : ""}`);

test("payments email the account's login email once per new state", async () => {
  const id = await placeOrder();
  const partial = await pay(id, 5000);
  assert.equal(partial.mail.to, "alice@example.com");
  assert.equal(partial.mail.subject, `Order ${id}: partial payment received`);
  assert.match(partial.mail.text, /We received \$50\.00 by Wire on Dec 30, 2026/);
  assert.match(partial.mail.text, /Balance due: \$150\.00\./);
  assert.doesNotMatch(partial.mail.text, /INTERNAL-REF-9|\$100\.00/);

  assert.equal(await pay(id, 5000), null, "the same payment saved twice sends nothing");
  assert.equal(await pay(id, 6000), null, "a partial payment edited to another partial amount sends nothing");

  const full = await pay(id, 20000);
  assert.equal(full.mail.subject, `Order ${id} is paid in full`);
  assert.match(full.mail.text, /payment of \$200\.00 by Wire/);

  await clearOrderRecord(stage, id, "order_payments");
  assert.equal(await pay(id, 20000), null, "undo, then the same payment again, sends nothing");
  assert.deepEqual(await history(id), ["partly_paid:sent", "paid:sent"]);
});

test("two requests at once send one email", async () => {
  const id = await placeOrder();
  const order = await load(id);
  const payment = { method: "wire", paid_on: "2026-12-30", amount_cents: 20000, due_cents: 20000, reference: null };
  const results = await Promise.all([changePayment(stage, order, payment, false), changePayment(stage, order, payment, false)]);
  assert.equal(results.filter((result) => result?.email).length, 1);
  assert.deepEqual(await history(id), ["paid:pending"]);
});

test("shipping sends tracking links, then only new tracking numbers", async () => {
  const id = await placeOrder();
  const shipped = await ship(id, ["1Z999AA10123456784", "1Z999AA10123456785"]);
  assert.equal(shipped.mail.subject, `Order ${id} has shipped`);
  assert.match(shipped.mail.text, /UPS 1Z999AA10123456784: https:\/\/www\.ups\.com\/track\?tracknum=1Z999AA10123456784/);
  assert.match(shipped.mail.html, /href="https:\/\/www\.ups\.com\/track\?tracknum=1Z999AA10123456785"/);

  assert.equal(await ship(id, ["1Z999AA10123456784", "1Z999AA10123456785"]), null, "saved again");
  assert.equal(await ship(id, ["1Z999AA10123456784"], false, "fedex"), null, "carrier edit and a removed number");
  const updated = await ship(id, ["1Z999AA10123456784", "1z999aa10123456785", "1Z999AA10123456786"]);
  assert.equal(updated.mail.subject, `Order ${id}: tracking updated`);
  assert.match(updated.mail.text, /1Z999AA10123456786/);
  assert.doesNotMatch(updated.mail.text, /1Z999AA10123456784/);

  await clearOrderRecord(stage, id, "order_shipments");
  assert.equal(await ship(id, ["1Z999AA10123456784"]), null, "undo shipped, then shipped again with a known number");
  assert.deepEqual(await history(id), ["shipped:sent", "tracking_updated:sent"]);
});

test("a shipment the customer was not told about stays quiet when edited", async () => {
  const id = await placeOrder();
  assert.equal(await ship(id, [], true), null);
  assert.equal(await ship(id, ["9400100000000000000000"]), null);
  assert.deepEqual(await history(id), ["shipped:skipped:operator"]);
});

test("cancel and restore", async () => {
  const id = await placeOrder();
  assert.equal(await setStatus(id, "cancelled", true), null);
  assert.equal(await setStatus(id, "submitted"), null, "no restore email when the cancel was not emailed");
  const cancelled = await setStatus(id, "cancelled");
  assert.equal(cancelled.mail.subject, `Order ${id} has been cancelled`);
  assert.equal(await setStatus(id, "cancelled"), null, "cancel pressed twice");
  const restored = await setStatus(id, "submitted");
  assert.equal(restored.mail.subject, `Order ${id} has been restored`);
  assert.deepEqual(await history(id), ["cancelled:skipped:operator", "cancelled:sent", "restored:sent"]);
});

test("opted-out customers get nothing, and the attempt is logged", async () => {
  const id = await placeOrder();
  await setStatusEmails(stage, alice, false);
  assert.equal(await statusEmailsOn(stage, alice), false);
  assert.equal(await statusEmailsOn(stage, bob), true, "one customer's setting is their own");
  assert.equal(await pay(id, 20000), null);
  await setStatusEmails(stage, alice, true);
  assert.ok(await ship(id, ["1Z999AA10123456784"]));
  assert.deepEqual(await history(id), ["paid:opted_out", "shipped:sent"]);
});

test("the unsubscribe link turns off only its own recipient", async () => {
  const id = await placeOrder();
  const email = await pay(id, 20000);
  const header = email.mail.headers["List-Unsubscribe"];
  const token = /\?token=([A-Za-z0-9_-]{43})>$/.exec(header)?.[1];
  assert.ok(token, header);
  assert.equal(email.mail.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assert.ok(email.mail.text.includes(`https://wholesale-orders-4a71.apps.grok.bot/unsubscribe#${token}`));
  assert.ok(email.mail.text.includes(`https://wholesale-orders-4a71.apps.grok.bot/account#order-${id}`));

  const target = await unsubscribeTarget(token);
  assert.deepEqual(target, { stage, subject: alice, recipient: "alice@example.com" });
  assert.equal(await unsubscribeTarget(`${token.slice(0, -1)}A` === token ? `${token.slice(0, -1)}B` : `${token.slice(0, -1)}A`), null);
  assert.equal(await unsubscribeTarget("short"), null);
  const stored = await sql("select token_hash from order_email_unsubscribe_tokens");
  assert.ok(stored.every((row) => row.token_hash !== token && /^[0-9a-f]{64}$/.test(row.token_hash)), "only the hash is stored");
  assert.equal(maskEmail("alice@example.com"), "a••••@example.com");
});

test("orders without an account use the typed email, and bad ones are skipped", async () => {
  const guest = await placeOrder({ submittedBy: "user:12345", contactEmail: "Guest@Example.com" });
  const email = await pay(guest, 20000);
  assert.equal(email.mail.to, "Guest@Example.com");
  assert.doesNotMatch(email.mail.text, /\/account#/, "no account link for a customer who cannot log in");
  assert.equal((await unsubscribeTarget(/token=([^>]+)>/.exec(email.mail.headers["List-Unsubscribe"])[1])).subject, "email:guest@example.com");

  const injected = await placeOrder({ submittedBy: null, contactEmail: "a@example.com,\r\nBcc: b@example.com" });
  assert.equal(await pay(injected, 20000), null);
  assert.deepEqual(await history(injected), ["paid:skipped:no_recipient"]);
});

test("unset mail, preview data and send failures never fail the change", async () => {
  const id = await placeOrder();
  delete process.env.GMAIL_USER;
  assert.equal(await pay(id, 20000), null);
  process.env.GMAIL_USER = "sender@example.test";
  assert.deepEqual(await history(id), ["paid:skipped:not_configured"]);

  const preview = await placeOrder({ orderStage: "preview" });
  assert.equal(await deliver(await changePayment("preview", await load(preview, "preview"), { method: "wire", paid_on: "2026-12-30", amount_cents: 20000, due_cents: 20000, reference: null }, false)), null);
  assert.deepEqual(((await listOrderEmails("preview"))[preview] ?? []).map((row) => row.reason), ["preview"]);

  const failing = await placeOrder();
  const saved = await changeShipment(stage, await load(failing), { carrier: "usps", shipped_on: "2026-12-30", tracking_numbers: [] }, false);
  assert.equal(await deliverStatusEmail(saved.email, async () => {
    throw new Error("SMTP down");
  }), "failed");
  assert.ok((await load(failing)).shipment, "the shipment is saved");
  assert.deepEqual(await history(failing), ["shipped:failed"]);

  // If recording the email breaks, the operator's change is still saved.
  const broken = await placeOrder();
  await sql("alter table order_status_emails rename to order_status_emails_away");
  try {
    const result = await changePayment(stage, await load(broken), { method: "wire", paid_on: "2026-12-30", amount_cents: 20000, due_cents: 20000, reference: null }, false);
    assert.deepEqual(result, { email: null });
  } finally {
    await sql("alter table order_status_emails_away rename to order_status_emails");
  }
  assert.equal((await load(broken)).payment.amount_cents, 20000);
});

test("every value is escaped in the HTML and kept to one line in the text", async () => {
  const id = await placeOrder();
  const { mail } = await ship(id, ["1Z999AA10123456784"]);
  assert.doesNotMatch(mail.html, /<script|<img|<b>/);
  assert.ok(mail.html.includes(escapeHtml(`<script>alert("x")</script> & Co' Bcc: evil@example.com`)));
  assert.ok(mail.html.includes("BPC-157 &lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(mail.text.includes(`Company: <script>alert("x")</script> & Co' Bcc: evil@example.com\n`));
  assert.doesNotMatch(mail.text, /\nBcc:/);
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.doesNotMatch(mail.text, /\$50\.00|\$100\.00|BATCH/i, "no line prices or batch numbers");
});

test("long orders are summarized", () => {
  const items = Array.from({ length: 9 }, (_, index) => ({ quantity: 1, name: `Item ${index}`, sku: null }));
  const { text } = renderStatusEmail({
    event: "restored",
    orderId: 4,
    placedAt: "2026-12-30T18:00:00Z",
    company: "Acme",
    items,
    payment: null,
    shipment: null,
    orderUrl: null,
    unsubscribeUrl: "https://example.test/unsubscribe#x",
  });
  assert.match(text, /Item 5\n {2}and 3 more items/);
  assert.match(text, /Order 4, placed Dec 30, 2026/);
});
