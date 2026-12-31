import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";

process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;

const { sql } = await import("../src/lib/db.ts");
const match = await import("../src/lib/coa-match.ts");
const inbox = await import("../src/lib/coa-inbox.ts");

const stage = "production";

// The seeded catalog names: the ORB-R line, plus Semaglutide (s10) and Tirzepatide (t10) for contrast.
const products = [
  { id: 10, name: "R10", sku: "RETA-10", aliases: [] },
  { id: 20, name: "R20", sku: "RETA-20", aliases: [] },
  { id: 36, name: "R40", sku: "RETA-36", aliases: [] },
  { id: 91, name: "s10", sku: "SEMA-10", aliases: [] },
  { id: 92, name: "t10", sku: "TRZ-10", aliases: [] },
  { id: 93, name: "BPC-157 10mg", sku: "BPC-10", aliases: [] },
];
const read = (text, fileName = "coa.pdf", sourcePath = null) =>
  match.readCoa({ fileName, sourcePath, text, products, customers: [] });

const titles = [
  "Retatrutide",
  "retatrutide",
  "RETATRUTIDE",
  "3G-RT",
  "3GRT",
  "3G RT",
  "3g-rt",
  "ORB-R",
  "ORB R",
  "ORBR",
  "orb-r",
];
const strengths = [
  [10, 10],
  [20, 20],
  [36, 36],
];

test("every title variant at every strength files to the ORB-R product of that strength", () => {
  for (const title of titles) {
    for (const [mg, id] of strengths) {
      for (const amount of [`${mg}mg`, `${mg} mg`, `${mg}MG`, `- ${mg}mg`]) {
        const label = `${title} ${amount}`;
        assert.equal(read(`Certificate of Analysis\nProduct: ${label}\nReport Date: 2026-11-03`).productId, id, label);
        assert.equal(read("Report Date: 2026-11-03", `${label}.pdf`).productId, id, `${label}.pdf`);
        assert.equal(read(`Report Date: 2026-11-03 ${label} purity 99%`).productId, id, `text ${label}`);
      }
    }
  }
  assert.equal(read("Compound: 3G-RT\nAmount: 10 mg/3 mL").productId, 10);
  assert.equal(read("anything", "Retatrutide10mg.pdf").productId, 10);
});

test("a catalog code joined to the name files only where it equals the stated strength", () => {
  for (const code of ["ORB-R10", "ORB R10", "orbr10", "3G-RT10", "Retatrutide 10"]) {
    assert.equal(read("anything", `${code}.pdf`).productId, 10, code);
  }
  assert.equal(read("anything", "ORB-R20.pdf").productId, 20);
  // R40 is the 36mg SKU, so "ORB-R40" is ambiguous and waits for the operator.
  assert.equal(read("anything", "ORB-R40.pdf").productId, null);
  assert.equal(read("Product: Retatrutide 36mg").productId, 36);
});

test("an unknown or missing strength is left for manual filing", () => {
  for (const title of ["Retatrutide", "3G-RT", "ORB-R"]) {
    const unknown = read(`Product: ${title} 40mg`);
    assert.equal(unknown.productId, null, title);
    assert.deepEqual(unknown.productCandidates.sort(), [10, 20, 36]);
    assert.match(unknown.reasons.join(" "), /no catalog product has that strength/);
    assert.equal(read(`Product: ${title} 15mg`).productId, null);
    assert.equal(read(`Product: ${title}`).productId, null);
    assert.equal(read("anything", `${title}.pdf`).productId, null);
    assert.equal(read(`Product: ${title} 10mcg`).productId, null);
  }
});

test("unrelated products do not match the ORB-R line", () => {
  assert.equal(read("Product: Semaglutide 10mg").productId, null);
  assert.equal(read("Product: Tirzepatide 10mg").productId, null);
  assert.equal(read("Product: BPC-157 10mg").productId, 93);
  assert.equal(read("anything", "s10.pdf").productId, 91);
  assert.equal(read("anything", "t10.pdf").productId, 92);
  assert.equal(read("Orbitrex Peptides report, Product: BPC-157 10mg").productId, 93);
  assert.deepEqual(match.synonymAliases(products[3]), []);
  assert.deepEqual(match.synonymAliases(products[5]), []);
  assert.deepEqual(match.synonymAliases(products[2]), ["Retatrutide 36mg"]);
  assert.deepEqual(match.synonymAliases(products[0]), ["Retatrutide 10mg", "Retatrutide 10"]);
});

test("manually added aliases still work alongside the synonyms", () => {
  const withAlias = products.map((p) => (p.id === 20 ? { ...p, aliases: ["Vendor RT-twenty"] } : p));
  const reading = match.readCoa({ fileName: "x.pdf", sourcePath: null, text: "Item: Vendor RT-twenty", products: withAlias, customers: [] });
  assert.equal(reading.productId, 20);
});

async function pdfWith(lines) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage();
  lines.forEach((line, i) => page.drawText(line, { x: 40, y: 760 - i * 20, font, size: 11 }));
  return Buffer.from(await doc.save());
}

test("the seeded catalog files a 3G-RT COA through the inbox, and holds an unknown strength", async () => {
  const idOf = async (sku) => Number((await sql("select id from products where app_stage = $1 and sku = $2", [stage, sku]))[0].id);
  const filed = await inbox.intakeCoa({
    stage,
    fileName: "coa.pdf",
    sourcePath: null,
    content: await pdfWith(["Certificate of Analysis", "Product: 3G-RT 36 mg", "Report Date: 2026-11-03"]),
  });
  assert.equal(filed.status, "filed");
  assert.equal(filed.productId, await idOf("RETA-36"));

  const viaName = await inbox.intakeCoa({
    stage,
    fileName: "ORB-R10.pdf",
    sourcePath: "Dropbox/Vendor",
    content: await pdfWith(["COA", "Report Date: 2026-11-04"]),
  });
  assert.equal(viaName.status, "filed");
  assert.equal(viaName.productId, await idOf("RETA-10"));

  const held = await inbox.intakeCoa({
    stage,
    fileName: "coa2.pdf",
    sourcePath: null,
    content: await pdfWith(["Certificate of Analysis", "Product: Retatrutide 40mg", "Report Date: 2026-11-05"]),
  });
  assert.equal(held.status, "held");
  assert.equal(held.item.product_id, null);
});
