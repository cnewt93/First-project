import assert from "node:assert/strict";
import { test } from "node:test";

// Makes db.ts use a fresh in-memory database instead of the local .pglite folder.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;

const { sql } = await import("../src/lib/db.ts");
const coas = await import("../src/lib/coas.ts");
const { coaLabel, formatCoaDate, parseCoaDate, COA_MAX_PER_PRODUCT } = await import("../src/lib/coa-format.ts");

const stage = "production";
const pdf = (text = "sample") => Buffer.from(`%PDF-1.4\n% SAMPLE FOR TESTING ONLY ${text}\n%%EOF\n`);

async function account(sub, status) {
  const rows = await sql(
    "insert into access_accounts (app_stage, viewer_sub, status) values ($1, $2, $3) returning id",
    [stage, sub, status],
  );
  return Number(rows[0].id);
}
const a = await account("customer:aaaaaaaa-0000-4000-8000-000000000001", "approved");
const b = await account("customer:bbbbbbbb-0000-4000-8000-000000000002", "approved");
const pending = await account("customer:cccccccc-0000-4000-8000-000000000003", "pending");
const [subA, subB, subPending] = [
  "customer:aaaaaaaa-0000-4000-8000-000000000001",
  "customer:bbbbbbbb-0000-4000-8000-000000000002",
  "customer:cccccccc-0000-4000-8000-000000000003",
];
const product = Number((await sql("select id from products where app_stage = $1 order by id limit 1", [stage]))[0].id);

const details = (coaDate, visibility = "all", accountIds = []) => ({
  coaDate,
  lot: null,
  laboratory: null,
  visibility,
  accountIds,
});
async function upload(coaDate, visibility, accountIds, productId = product) {
  const result = await coas.createCoa({
    stage,
    productId,
    fileName: `../sample "${coaDate}".pdf`,
    content: pdf(coaDate),
    details: details(coaDate, visibility, accountIds),
  });
  assert.equal(result.status, "saved");
  return result.id;
}
const visibleTo = async (sub) => (await coas.listCoasForViewer(stage, sub))[product]?.map((coa) => coa.coa_date) ?? [];

test("PDF checks look at the bytes and keep file names safe", () => {
  assert.equal(coas.isPdf(pdf()), true);
  assert.equal(coas.isPdf(Buffer.from("PK\x03\x04 not a pdf")), false);
  assert.equal(coas.isPdf(Buffer.from("%PD")), false);
  assert.equal(coas.safePdfFileName('../../etc/"evil"\r\n.PDF'), "evil.pdf");
  assert.equal(coas.safePdfFileName(""), "coa.pdf");
  assert.equal(coas.parseCoaId("not-a-uuid"), null);
});

test("COA dates must be real dates and read as plain text", () => {
  assert.equal(parseCoaDate("2026-02-30"), null);
  assert.equal(parseCoaDate("2026-12-12"), "2026-12-12");
  assert.equal(formatCoaDate("2026-12-12"), "Dec 12, 2026");
  assert.equal(coaLabel({ coa_date: "2026-01-05" }), "COA · Jan 5, 2026");
  assert.equal(typeof coas.parseCoaDetails({ coaDate: "", visibility: "all" }), "string");
  // Chosen customers with none chosen is allowed: the COA is on file but shown to no one.
  assert.deepEqual(coas.parseCoaDetails({ coaDate: "2026-12-12", visibility: "selected", accountIds: "" }), {
    coaDate: "2026-12-12",
    lot: null,
    laboratory: null,
    visibility: "selected",
    accountIds: [],
  });
  assert.deepEqual(coas.parseCoaDetails({ coaDate: "2026-12-12", visibility: "selected", accountIds: `${a},${a},${b}` }), {
    coaDate: "2026-12-12",
    lot: null,
    laboratory: null,
    visibility: "selected",
    accountIds: [a, b],
  });
});

test("each viewer sees exactly the COAs shown to them, newest first", async () => {
  const everyone = await upload("2026-10-01", "all");
  const onlyA = await upload("2026-12-12", "selected", [a]);
  const aAndB = await upload("2026-11-20", "selected", [a, b]);

  assert.deepEqual(await visibleTo(subA), ["2026-12-12", "2026-11-20", "2026-10-01"]);
  assert.deepEqual(await visibleTo(subB), ["2026-11-20", "2026-10-01"]);
  assert.deepEqual(await visibleTo(subPending), []);
  assert.deepEqual(await visibleTo("customer:unknown"), []);
  assert.deepEqual(await visibleTo(null), ["2026-12-12", "2026-11-20", "2026-10-01"]);

  assert.ok(await coas.coaFileForViewer(stage, onlyA, subA));
  assert.equal(await coas.coaFileForViewer(stage, onlyA, subB), null);
  assert.equal(await coas.coaFileForViewer(stage, everyone, subPending), null);
  assert.equal(await coas.coaFileForViewer("preview", everyone, null), null);
  const file = await coas.coaFileForViewer(stage, aAndB, subB);
  assert.equal(Buffer.from(file.content).toString(), pdf("2026-11-20").toString());
  assert.equal(file.fileName, "sample -2026-11-20.pdf");
});

test("listing for admin never needs the file bytes and reports viewers", async () => {
  const list = await coas.listCoasForAdmin(stage);
  assert.equal(list.length, 3);
  assert.deepEqual(list.find((coa) => coa.coa_date === "2026-11-20").account_ids, [a, b].sort((x, y) => x - y));
  assert.ok(list.every((coa) => !("content" in coa)));
});

test("visibility can only name approved accounts, and edits replace it", async () => {
  const bad = await coas.createCoa({
    stage,
    productId: product,
    fileName: "x.pdf",
    content: pdf(),
    details: details("2026-01-01", "selected", [pending]),
  });
  assert.deepEqual(bad, { status: "unknown-accounts", accountIds: [pending] });

  const onlyA = (await coas.listCoasForAdmin(stage)).find((coa) => coa.coa_date === "2026-12-12").id;
  assert.equal((await coas.updateCoa(stage, onlyA, details("2026-12-15", "selected", [b]))).status, "saved");
  assert.deepEqual(await visibleTo(subA), ["2026-11-20", "2026-10-01"]);
  assert.deepEqual(await visibleTo(subB), ["2026-12-15", "2026-11-20", "2026-10-01"]);
  assert.equal((await coas.updateCoa(stage, crypto.randomUUID(), details("2026-12-15"))).status, "unknown-coa");
});

test("removing an account or a product leaves no visibility rows behind", async () => {
  await sql("delete from access_accounts where id = $1", [b]);
  const orphans = await sql(
    "select count(*)::int as n from product_coa_viewers v left join access_accounts a on a.id = v.account_id where a.id is null",
  );
  assert.equal(orphans[0].n, 0);

  const extra = Number(
    (await sql("insert into products (app_stage, name) values ($1, 'Throwaway') returning id", [stage]))[0].id,
  );
  await upload("2026-05-05", "selected", [a], extra);
  await sql("delete from products where id = $1", [extra]);
  const left = await sql(
    "select (select count(*)::int from product_coas where product_id = $1) as coas, (select count(*)::int from product_coa_files f left join product_coas c on c.id = f.coa_id where c.id is null) as files",
    [extra],
  );
  assert.deepEqual(left[0], { coas: 0, files: 0 });
});

test("deleting a COA removes it and its file", async () => {
  const id = (await coas.listCoasForAdmin(stage)).find((coa) => coa.coa_date === "2026-10-01").id;
  assert.equal(await coas.deleteCoa(stage, id), true);
  assert.equal(await coas.deleteCoa(stage, id), false);
  assert.equal(await coas.coaFileForViewer(stage, id, null), null);
});

test(`a product holds at most ${COA_MAX_PER_PRODUCT} COAs`, async () => {
  const other = Number((await sql("select id from products where app_stage = $1 order by id offset 1 limit 1", [stage]))[0].id);
  for (let i = 0; i < COA_MAX_PER_PRODUCT; i += 1) await upload("2026-03-03", "all", [], other);
  const result = await coas.createCoa({
    stage,
    productId: other,
    fileName: "one-more.pdf",
    content: pdf(),
    details: details("2026-03-04"),
  });
  assert.deepEqual(result, { status: "too-many" });
});
