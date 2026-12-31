import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";

process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;

const { sql } = await import("../src/lib/db.ts");
const match = await import("../src/lib/coa-match.ts");
const inbox = await import("../src/lib/coa-inbox.ts");
const coas = await import("../src/lib/coas.ts");

const stage = "production";

async function pdfWith(lines) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage();
  lines.forEach((line, i) => page.drawText(line, { x: 40, y: 760 - i * 20, font, size: 11 }));
  return Buffer.from(await doc.save());
}

async function account(sub, company, status = "approved") {
  const rows = await sql(
    "insert into access_accounts (app_stage, viewer_sub, company, status) values ($1, $2, $3, $4) returning id",
    [stage, sub, company, status],
  );
  return Number(rows[0].id);
}

const acme = await account("customer:acme", "Acme Research LLC");
const northwind = await account("customer:northwind", "Northwind");
await account("customer:pending", "Pending Co", "pending");
const productId = async (sku) => Number((await sql("select id from products where app_stage = $1 and sku = $2", [stage, sku]))[0].id);
const bpc = await productId("BPC-10");
const ss10 = await productId("SS-10");

test("dates, lots and laboratories are read from common COA wording", () => {
  assert.equal(match.readCoaDate("Report Date: December 12, 2026  Manufactured 2026-01-02"), "2026-12-12");
  assert.equal(match.readCoaDate("Tested on 03/04/2026"), "2026-03-04");
  assert.equal(match.readCoaDate("12 Nov 2026"), "2026-11-12");
  assert.equal(match.readCoaDate("Sampled 2026-01-02, shipped 2026-01-09"), null);
  assert.equal(match.readCoaDate("Sampled 2026-01-02, released 2026-01-09"), "2026-01-09");
  assert.equal(match.readLot("Lot No: BPC2409A Purity 99%"), "BPC2409A");
  assert.equal(match.readLot("Batch # SS-778"), "SS-778");
  assert.equal(match.readLaboratory("Laboratory: Janoshik Analytical\nResults"), "Janoshik Analytical");
});

test("a product is matched by SKU, name or alias, and a longer name wins over a shorter one", () => {
  const products = [
    { id: 1, name: "BPC-157", sku: null, aliases: [] },
    { id: 2, name: "BPC-157 10mg", sku: "BPC-10", aliases: ["Body Protection Compound"] },
    { id: 3, name: "SS-31 10mg", sku: "SS-10", aliases: [] },
  ];
  const read = (text, fileName = "coa.pdf", sourcePath = null) =>
    match.readCoa({ fileName, sourcePath, text, products, customers: [] });
  assert.equal(read("Product: BPC-157 10mg").productId, 2);
  assert.equal(read("anything", "BPC-10 lot 5.pdf").productId, 2);
  assert.equal(read("Compound: body protection compound").productId, 2);
  assert.equal(read("Product: BPC-157").productId, 1);
  assert.equal(read("BPC-157 10mg and SS-31 10mg").productId, null);
  assert.equal(read("nothing here").productId, null);
});

test("a customer named in the folder is matched, and pending customers are not offered", async () => {
  const pdf = await pdfWith(["Certificate of Analysis", "Product: BPC-157 10mg", "Report Date: 2026-11-03", "Lot: B1"]);
  const result = await inbox.intakeCoa({
    stage,
    fileName: "coa-4471.pdf",
    sourcePath: "Acme Research LLC/coa-4471.pdf",
    content: pdf,
  });
  assert.equal(result.status, "filed");
  assert.equal(result.productId, bpc);
  assert.equal(result.accountId, acme);
  const visible = await coas.listCoasForViewer(stage, "customer:acme");
  assert.equal(visible[bpc].length, 1);
  assert.equal(visible[bpc][0].lot, "B1");
  assert.deepEqual(await coas.listCoasForViewer(stage, "customer:northwind"), {});

  const again = await inbox.intakeCoa({ stage, fileName: "copy.pdf", sourcePath: null, content: pdf });
  assert.equal(again.status, "duplicate");
});

test("an uncertain COA waits in the inbox and is filed with the operator's choices", async () => {
  const pdf = await pdfWith(["Certificate of Analysis", "Product: SS-31 10mg", "Report Date: 2026-10-01"]);
  const held = await inbox.intakeCoa({ stage, fileName: "scan.pdf", sourcePath: null, content: pdf });
  assert.equal(held.status, "held");
  assert.equal(held.item.product_id, ss10);
  assert.equal(held.item.account_id, null);
  assert.ok(held.item.reasons.includes("No customer name was found."));

  const refused = await inbox.fileInboxItem(stage, held.item.id, {
    productId: ss10,
    accountId: northwind,
    coaDate: "",
    lot: null,
    laboratory: null,
  });
  assert.equal(refused.status, "failed");

  const filed = await inbox.fileInboxItem(stage, held.item.id, {
    productId: ss10,
    accountId: northwind,
    coaDate: "2026-10-01",
    lot: null,
    laboratory: null,
  });
  assert.equal(filed.status, "filed");
  assert.equal((await inbox.listInbox(stage)).length, 0);
  const seen = await coas.listCoasForViewer(stage, "customer:northwind");
  assert.equal(seen[ss10].length, 1);
  assert.equal(await coas.coaFileForViewer(stage, filed.coaId, "customer:acme"), null);
});

test("adding a match name lets a waiting COA be filed when read again", async () => {
  const pdf = await pdfWith(["COA", "Client: NW Labs", "Item: SS-10", "Date of analysis: 2026-09-09"]);
  const held = await inbox.intakeCoa({ stage, fileName: "nw.pdf", sourcePath: null, content: pdf });
  assert.equal(held.status, "held");
  assert.equal(await inbox.addAlias(stage, { accountId: northwind }, "NW Labs"), null);
  assert.match(await inbox.addAlias(stage, { accountId: northwind }, "x"), /3 to 100/);
  const result = await inbox.rematchInbox(stage);
  assert.equal(result.filed, 1);
  assert.equal((await inbox.listInbox(stage)).length, 0);
});

test("a PDF with no text is matched on its file name alone", async () => {
  const blank = await pdfWith([]);
  const result = await inbox.intakeCoa({
    stage,
    fileName: "Northwind TB500-10 2026-08-08.pdf",
    sourcePath: null,
    content: blank,
  });
  assert.equal(result.status, "filed");
  assert.equal(result.accountId, northwind);
});
