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

test("a COA with no matching customer is filed on its product and assigned later", async () => {
  const pdf = await pdfWith(["Certificate of Analysis", "Product: SS-31 10mg", "Report Date: 2026-10-01"]);
  const filed = await inbox.intakeCoa({ stage, fileName: "scan.pdf", sourcePath: null, content: pdf });
  assert.equal(filed.status, "filed");
  assert.equal(filed.productId, ss10);
  assert.equal(filed.accountId, null);
  // Shown to no customer while unassigned.
  assert.deepEqual(await coas.listCoasForViewer(stage, "customer:northwind"), {});
  assert.equal(await coas.coaFileForViewer(stage, filed.coaId, "customer:northwind"), null);
  const unassigned = (await coas.listCoasForAdmin(stage)).find((coa) => coa.id === filed.coaId);
  assert.equal(unassigned.visibility, "selected");
  assert.deepEqual(unassigned.account_ids, []);
  // The operator assigns it later by editing the COA.
  const assigned = await coas.updateCoa(stage, filed.coaId, {
    coaDate: "2026-10-01",
    lot: null,
    laboratory: null,
    visibility: "selected",
    accountIds: [northwind],
  });
  assert.equal(assigned.status, "saved");
  assert.equal((await coas.listCoasForViewer(stage, "customer:northwind"))[ss10].length, 1);
  assert.equal(await coas.coaFileForViewer(stage, filed.coaId, "customer:acme"), null);
});

test("a COA whose product is unknown waits in the inbox and is filed with the operator's choices", async () => {
  const pdf = await pdfWith(["Certificate of Analysis", "Product: Mystery Peptide 5mg", "Report Date: 2026-10-02"]);
  const held = await inbox.intakeCoa({ stage, fileName: "mystery.pdf", sourcePath: null, content: pdf });
  assert.equal(held.status, "held");
  assert.equal(held.item.product_id, null);
  const refused = await inbox.fileInboxItem(stage, held.item.id, {
    productId: ss10,
    accountId: null,
    coaDate: "",
    lot: null,
    laboratory: null,
  });
  assert.equal(refused.status, "failed");
  // Filing without a customer is allowed.
  const filed = await inbox.fileInboxItem(stage, held.item.id, {
    productId: ss10,
    accountId: null,
    coaDate: "2026-10-02",
    lot: null,
    laboratory: null,
  });
  assert.equal(filed.status, "filed");
  assert.equal((await inbox.listInbox(stage)).length, 0);
});

test("adding a match name lets a waiting COA be filed when read again", async () => {
  const pdf = await pdfWith(["COA", "Client: NW Labs", "Item: NW-SS-SPECIAL", "Date of analysis: 2026-09-09"]);
  const held = await inbox.intakeCoa({ stage, fileName: "nw.pdf", sourcePath: null, content: pdf });
  assert.equal(held.status, "held");
  assert.equal(await inbox.addAlias(stage, { productId: ss10 }, "NW-SS-SPECIAL"), null);
  assert.match(await inbox.addAlias(stage, { accountId: northwind }, "x"), /3 to 100/);
  const result = await inbox.rematchInbox(stage);
  assert.equal(result.filed, 1);
  assert.equal((await inbox.listInbox(stage)).length, 0);
});

test("lab COA layouts name the product, client, date, lot and laboratory", () => {
  const products = [
    { id: 1, name: "KLOW 80mg", sku: "KLOW", aliases: [] },
    { id: 2, name: "BPC-157 10mg", sku: "BPC-10", aliases: [] },
    { id: 3, name: "GHK-Cu 50mg", sku: "GHK-50", aliases: [] },
    { id: 4, name: "KPV 10mg", sku: "KPV-10", aliases: [] },
    { id: 5, name: "NAD+ 500mg", sku: "NAD-500", aliases: [] },
    { id: 6, name: "Selank 10mg", sku: "SELA-10", aliases: [] },
    { id: 7, name: "Selank 30mg", sku: "SELA-30", aliases: [] },
    { id: 8, name: "MT-I 10mg", sku: "MT-1", aliases: ["MT-1 10mg"] },
  ];
  const customers = [
    { id: 10, names: ["Cellora Labs"] },
    { id: 11, names: ["G3 Peptides"] },
    { id: 12, names: ["Synthesis Peptides"] },
  ];
  const read = (text, sourcePath = null) => match.readCoa({ fileName: "coa.pdf", sourcePath, text, products, customers });

  // Freedom Diagnostics: a blend lists its ingredients, which must not count as separate products.
  const blend = read(
    "Certificate of Analysis\nFreedomDiagnosticsTesting.com\nClient: CELLORA LABS\nReceived: 07/22/2026\nReported: 7/25/2026\nLot: KLOW80826\nProduct: KLOW 80mg Purity:\nVial 1: GHK-Cu – 47.82 mg\nKPV – 9.95 mg\nBPC-157 – 6.20 mg",
  );
  assert.equal(blend.productId, 1);
  assert.equal(blend.accountId, 10);
  assert.equal(blend.coaDate, "2026-07-25");
  assert.equal(blend.lot, "KLOW80826");
  assert.equal(blend.laboratory, "Freedom Diagnostics");

  // ILS: the title line names the product, and the strength may be written twice.
  const ils = read("ILS Laboratories\nCertificate of Analysis\n\nNAD+ - 500mg PASS\nTested for: G3 Peptides\nLot Number: NAD500726\nAnalysis Date: 06/30/2026");
  assert.equal(ils.productId, 5);
  assert.equal(ils.accountId, 11);
  assert.equal(ils.coaDate, "2026-06-30");
  assert.equal(ils.lot, "NAD500726");

  // Vanguard: the client sits on the line after "Report To:".
  const vanguard = read(
    "Vanguard Laboratory\nReport To: Compound: Selank\n\nSynthesis Peptides Amount: 10 mg\nLot Number: SEL1\nDate Released: 11/11/2026\nCertificate of Analysis\nSelank 10 mg",
  );
  assert.equal(vanguard.accountId, 12);
  assert.equal(vanguard.coaDate, "2026-11-11");

  // The same compound at a strength the catalog does not carry is left for the operator.
  const other = read("Client: CELLORA LABS\nReported: 7/25/2026\nProduct: Selank 40 mg");
  assert.equal(other.productId, null);
  assert.ok(other.reasons.some((reason) => /no catalog product has that strength/.test(reason)));
  // With only one Selank in the catalog, it is still not filed automatically.
  const oneSelank = match.readCoa({
    fileName: "coa.pdf",
    sourcePath: null,
    text: "Client: CELLORA LABS\nReported: 7/25/2026\nProduct: Selank 40 mg",
    products: products.filter((p) => p.id !== 7),
    customers,
  });
  assert.equal(oneSelank.productId, null);
  assert.deepEqual(oneSelank.productCandidates, [6]);

  // The vendor folder stands in for the customer when the PDF text does not name it.
  const folder = read("Certificate of Analysis\nProduct: MT-1 10mg\nReported: 8/15/2026", "Cellora Labs/Aura.pdf");
  assert.equal(folder.productId, 8);
  assert.equal(folder.accountId, 10);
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
