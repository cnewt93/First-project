import assert from "node:assert/strict";
import { test } from "node:test";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { PDFDocument, StandardFonts } from "pdf-lib";

process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;
delete process.env.COA_EMAIL_LABEL;
const USER = "coas@orbitrex.test";
const PASSWORD = "abcd efgh ijkl mnop";
process.env.GMAIL_USER = USER;
process.env.GMAIL_APP_PASSWORD = PASSWORD;

const { sql } = await import("../src/lib/db.ts");
const email = await import("../src/lib/coa-email.ts");
const coas = await import("../src/lib/coas.ts");

const stage = "production";

async function pdfWith(lines) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage();
  lines.forEach((line, i) => page.drawText(line, { x: 40, y: 760 - i * 20, font, size: 11 }));
  return Buffer.from(await doc.save());
}

async function rawEmail({ from, subject, messageId, attachments = [], text = "COA attached." }) {
  return new MailComposer({ from, to: USER, subject, messageId, text, attachments }).compile().build();
}

await sql(
  "insert into access_accounts (app_stage, viewer_sub, company, status) values ($1, 'customer:cellora', 'Cellora Labs', 'approved')",
  [stage],
);
const bpc = Number((await sql("select id from products where app_stage = $1 and sku = 'BPC-10'", [stage]))[0].id);

/** Stands in for ImapFlow on Gmail: serves the given messages under the labels it lists. */
function mockGmail(messages, { labels = ["INBOX", "COAs", "[Gmail]/All Mail"], connectError = null } = {}) {
  const calls = { opened: [], fetched: [], flagged: [], loggedOut: false };
  const client = {
    capabilities: new Map([["IMAP4rev1", true], ["X-GM-EXT-1", true]]),
    async connect() {
      if (connectError) throw connectError;
    },
    list: async () =>
      labels.map((path) => ({
        path,
        name: path.split("/").pop(),
        specialUse: path === "INBOX" ? "\\Inbox" : path === "[Gmail]/All Mail" ? "\\All" : undefined,
      })),
    async mailboxOpen(path) {
      calls.opened.push(path);
      return { exists: messages.length, uidValidity: 7n };
    },
    fetchAll: async () =>
      messages.map((m) => ({
        uid: m.uid,
        size: m.source.byteLength,
        envelope: { messageId: m.messageId, subject: m.subject, from: [{ name: m.fromName, address: m.fromAddress }] },
      })),
    async fetchOne(uid) {
      calls.fetched.push(Number(uid));
      return { source: messages.find((m) => m.uid === Number(uid)).source };
    },
    async messageFlagsAdd(uid, flags, options) {
      calls.flagged.push({ uid: Number(uid), flags, useLabels: options.useLabels });
      return true;
    },
    async logout() {
      calls.loggedOut = true;
    },
  };
  return { client, calls };
}

async function message(uid, { fromName, fromAddress, subject, attachments }) {
  const messageId = `<coa-${uid}-${Math.random().toString(36).slice(2)}@vendor.test>`;
  const source = await rawEmail({ from: `${fromName} <${fromAddress}>`, subject, messageId, attachments });
  return { uid, messageId, subject, fromName, fromAddress, source };
}

const celloraCoa = await pdfWith([
  "Certificate of Analysis",
  "FreedomDiagnosticsTesting.com",
  "Reported: 7/25/2026",
  "Lot: BPC0725",
  "Product: BPC-157 10mg Purity:",
]);

test("one PDF in a labelled email is filed for the vendor named by the sender, and the email is labelled", async () => {
  const first = await message(1, {
    fromName: "Cellora Labs QA",
    fromAddress: "qa@celloralabs.com",
    subject: "July COAs",
    attachments: [{ filename: "BPC0725.pdf", content: celloraCoa, contentType: "application/pdf" }],
  });
  const { client, calls } = mockGmail([first]);
  const result = await email.syncEmailCoas(stage, { client });
  assert.ok(!("error" in result), result.error);
  assert.equal(result.filed, 1);
  assert.equal(result.messages, 1);
  assert.equal(result.remaining, 0);
  assert.deepEqual(result.files, [{ message: "July COAs", file: "BPC0725.pdf", outcome: "filed", detail: "filed for its vendor" }]);
  // Only the label is opened, never the inbox or All Mail.
  assert.deepEqual(calls.opened, ["COAs"]);
  assert.deepEqual(calls.flagged, [{ uid: 1, flags: [email.FILED_LABEL], useLabels: true }]);
  assert.ok(calls.loggedOut);

  const visible = await coas.listCoasForViewer(stage, "customer:cellora");
  assert.equal(visible[bpc].length, 1);
  assert.equal(visible[bpc][0].lot, "BPC0725");
  const rows = await sql("select message_id, outcome, sender from email_coa_messages where app_stage = $1", [stage]);
  assert.deepEqual(rows, [{ message_id: first.messageId, outcome: "filed", sender: "qa@celloralabs.com" }]);
  const files = await sql("select file_name, outcome, length(sha256) as len from email_coa_attachments");
  assert.deepEqual(files, [{ file_name: "BPC0725.pdf", outcome: "filed", len: 64 }]);

  // Checking again reads nothing: the message is skipped by its Message-ID.
  const again = mockGmail([first]);
  const second = await email.syncEmailCoas(stage, { client: again.client });
  assert.equal(second.messages, 0);
  assert.equal(second.filed, 0);
  assert.deepEqual(again.calls.fetched, []);
  assert.deepEqual(again.calls.flagged, []);
});

test("an email without a PDF is ignored, recorded once and not labelled", async () => {
  const plain = await message(2, {
    fromName: "G3 Peptides",
    fromAddress: "orders@g3peptides.com",
    subject: "Your order shipped",
    attachments: [{ filename: "notes.txt", content: "tracking 123" }],
  });
  const { client, calls } = mockGmail([plain]);
  const result = await email.syncEmailCoas(stage, { client });
  assert.equal(result.ignored, 1);
  assert.equal(result.messages, 1);
  assert.deepEqual(result.files, []);
  assert.deepEqual(calls.flagged, []);
  const again = mockGmail([plain]);
  assert.equal((await email.syncEmailCoas(stage, { client: again.client })).messages, 0);
  assert.deepEqual(again.calls.fetched, []);
});

test("a PDF that does not match stays in the inbox, and receipts are skipped", async () => {
  const unknown = await pdfWith(["Certificate of Analysis", "Product: Mystery Compound 5mg", "Reported: 8/1/2026"]);
  const invoice = await pdfWith(["Invoice 2231", "Amount due: $400"]);
  const mixed = await message(3, {
    fromName: "Someone",
    fromAddress: "lab@unknown-lab.test",
    subject: "Results",
    attachments: [
      { filename: "result.pdf", content: unknown, contentType: "application/pdf" },
      { filename: "invoice.pdf", content: invoice, contentType: "application/octet-stream" },
    ],
  });
  const { client, calls } = mockGmail([mixed]);
  const result = await email.syncEmailCoas(stage, { client });
  assert.equal(result.held, 1);
  assert.equal(result.skipped, 1);
  assert.deepEqual(
    result.files.map((f) => [f.file, f.outcome]),
    [
      ["result.pdf", "held"],
      ["invoice.pdf", "skipped"],
    ],
  );
  assert.deepEqual(calls.flagged.map((f) => f.uid), [3]);
  const waiting = await sql("select source_path from coa_inbox where app_stage = $1 and file_name = 'result.pdf'", [stage]);
  assert.equal(waiting[0].source_path, "Someone/Results/result.pdf");
});

test("each run is capped and the rest is reported as remaining", async () => {
  const many = [];
  for (let uid = 10; uid < 14; uid += 1) {
    many.push(await message(uid, { fromName: "Nobody", fromAddress: "x@y.test", subject: `Note ${uid}`, attachments: [] }));
  }
  const first = await email.syncEmailCoas(stage, { client: mockGmail(many).client, limit: 3 });
  assert.equal(first.messages, 3);
  assert.equal(first.remaining, 1);
  const second = await email.syncEmailCoas(stage, { client: mockGmail(many).client, limit: 3 });
  assert.equal(second.messages, 1);
  assert.equal(second.remaining, 0);
});

test("a refused password gives a clear error that never echoes the secret", async () => {
  const refused = Object.assign(new Error(`Invalid credentials for ${USER} / ${PASSWORD}`), {
    authenticationFailed: true,
    serverResponseCode: "AUTHENTICATIONFAILED",
    responseText: "Invalid credentials (Failure)",
  });
  const { client } = mockGmail([], { connectError: refused });
  const result = await email.syncEmailCoas(stage, { client });
  assert.match(result.error, /^Gmail refused the sign-in for coas@orbitrex\.test\./);
  assert.match(result.error, /GMAIL_APP_PASSWORD/);
  assert.ok(!result.error.includes(PASSWORD));
  assert.ok(!result.error.includes(PASSWORD.replace(/ /g, "")));
});

test("ImapFlow's own refused-login error is recognised", async () => {
  const { createServer } = await import("node:net");
  const { ImapFlow } = await import("imapflow");
  // Answers like Gmail does to a wrong app password.
  const server = createServer((socket) => {
    socket.write("* OK Gimap ready\r\n");
    socket.on("data", (data) => {
      for (const line of data.toString().split("\r\n").filter(Boolean)) {
        const [tag, command] = line.split(" ");
        if (/^CAPABILITY$/i.test(command)) socket.write(`* CAPABILITY IMAP4rev1 X-GM-EXT-1\r\n${tag} OK Thats all she wrote!\r\n`);
        else if (/^LOGIN$/i.test(command)) socket.write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
        else socket.write(`${tag} OK\r\n`);
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const client = new ImapFlow({
    host: "127.0.0.1",
    port: server.address().port,
    secure: false,
    doSTARTTLS: false,
    auth: { user: USER, pass: PASSWORD },
    logger: false,
  });
  client.on("error", () => undefined);
  try {
    const result = await email.syncEmailCoas(stage, { client });
    assert.match(result.error, /^Gmail refused the sign-in for coas@orbitrex\.test\./);
    assert.ok(!result.error.includes(PASSWORD));
  } finally {
    server.close();
  }
});

test("a missing label, a system folder and IMAP being off are named plainly", async () => {
  const missing = await email.syncEmailCoas(stage, { client: mockGmail([], { labels: ["INBOX", "Receipts"] }).client });
  assert.match(missing.error, /The Gmail label "COAs" was not found in coas@orbitrex\.test\./);

  process.env.COA_EMAIL_LABEL = "INBOX";
  const inbox = mockGmail([]);
  const system = await email.syncEmailCoas(stage, { client: inbox.client });
  assert.match(system.error, /system folder/);
  assert.deepEqual(inbox.calls.opened, []);
  delete process.env.COA_EMAIL_LABEL;

  const off = Object.assign(new Error("Command failed"), {
    responseText: "[ALERT] Your account is not enabled for IMAP use. Please visit your Gmail settings page.",
  });
  const disabled = await email.syncEmailCoas(stage, { client: mockGmail([], { connectError: off }).client });
  assert.match(disabled.error, /^IMAP is turned off for coas@orbitrex\.test\./);
  assert.match(disabled.error, /Google Workspace/);

  const unreachable = Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
  assert.equal(
    (await email.syncEmailCoas(stage, { client: mockGmail([], { connectError: unreachable }).client })).error,
    "Could not reach imap.gmail.com (ENOTFOUND). Try again in a minute.",
  );
});

test("without the Gmail settings, email import is off", async () => {
  delete process.env.GMAIL_APP_PASSWORD;
  assert.deepEqual(email.emailImportSettings(), { configured: false, account: USER, label: "COAs" });
  assert.match((await email.syncEmailCoas(stage)).error, /^Email import is off/);
  process.env.GMAIL_APP_PASSWORD = PASSWORD;
  process.env.COA_EMAIL_LABEL = "Vendor COAs";
  assert.deepEqual(email.emailImportSettings(), { configured: true, account: USER, label: "Vendor COAs" });
  delete process.env.COA_EMAIL_LABEL;
});

test("the sender names the vendor, except for mail the account sent itself", () => {
  assert.equal(email.senderHint({ name: "QA", address: "qa@celloralabs.com" }, USER), "Cellora Labs");
  assert.equal(email.senderHint({ name: "", address: "lab@g3peptides.com" }, USER), "G3");
  assert.equal(email.senderHint({ name: "Jane Roe", address: "jane@acme.test" }, USER), "Jane Roe");
  assert.equal(email.senderHint({ name: "", address: "info@acme-research.com" }, USER), "acme-research");
  assert.equal(email.senderHint({ name: "Me", address: USER.toUpperCase() }, USER), null);
});
