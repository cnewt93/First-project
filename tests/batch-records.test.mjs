import assert from "node:assert/strict";
import { test } from "node:test";

// Makes db.ts use a fresh in-memory database instead of the local .pglite folder.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;

const { sql, transaction } = await import("../src/lib/db.ts");
const { batchHistory, batchesByLine, listBatches, saveBatchColor, saveLineBatches } = await import("../src/lib/batches.ts");

const stage = "production";
const by = "owner@example.com";
const products = (await sql("select id from products where app_stage = $1 order by id limit 2", [stage])).map((row) => Number(row.id));

async function addOrder(...lines) {
  const [{ id }] = await sql("insert into orders (app_stage, company, contact_name, submitted_by) values ($1, 'Acme', 'Dana', 'user:test') returning id", [stage]);
  const lineIds = [];
  for (const [productId, quantity] of lines) {
    const [line] = await sql("insert into order_lines (order_id, product_id, product_name, quantity) values ($1, $2, 'Example', $3) returning id", [id, productId, quantity]);
    lineIds.push(Number(line.id));
  }
  return { id: Number(id), lineIds };
}
const pairs = (list) => list.map(([number, quantity, color = null]) => ({ number, quantity, color }));
const save = (order, ...changes) =>
  transaction((query) =>
    saveLineBatches(query, {
      stage,
      orderId: order.id,
      by,
      changes: changes.map(([lineId, entries, expected = []]) => ({ lineId, entries: pairs(entries), expected: pairs(expected) })),
    }),
  );
const held = async (lineId) => ((await batchesByLine(stage)).get(lineId) ?? []).map((entry) => [entry.batch_number, entry.quantity, entry.lid_crimp_color]);
const refused = (status, pattern) => (error) => error.status === status && pattern.test(error.message);

test("a line is split over batches, and the edit history keeps every version", async () => {
  const order = await addOrder([products[0], 10]);
  const [line] = order.lineIds;
  await save(order, [line, [["S-1", 6, "Green"], ["S-2", 4, "Blue"]]]);
  await save(order, [line, [["S-1", 10]], [["S-1", 6], ["S-2", 4]]]);
  await save(order, [line, [], [["S-1", 10]]]);
  assert.deepEqual(await held(line), []);

  const history = await batchHistory(stage, { orderId: order.id });
  const values = (list) => list.map((entry) => `${entry.batch_number} ${entry.lid_crimp_color} ${entry.quantity}`);
  assert.deepEqual(history.map((entry) => [values(entry.old_value), values(entry.new_value), entry.changed_by]), [
    [["S-1 Green 10"], [], by],
    [["S-1 Green 6", "S-2 Blue 4"], ["S-1 Green 10"], by],
    [[], ["S-1 Green 6", "S-2 Blue 4"], by],
  ]);
});

test("more than the line holds is refused, and nothing in that save is kept", async () => {
  const order = await addOrder([products[0], 10], [products[1], 5]);
  const [first, second] = order.lineIds;
  await assert.rejects(save(order, [first, [["Q-1", 10]]], [second, [["Q-2", 3], ["Q-3", 3]]]), refused(400, /add up to 6, but the order has 5/));
  assert.deepEqual([await held(first), await held(second)], [[], []]);
  assert.ok(!(await listBatches(stage)).some((batch) => batch.batch_number.startsWith("Q-")));
});

test("a change made elsewhere is not overwritten, and a repeated save adds no history", async () => {
  const order = await addOrder([products[0], 10]);
  const [line] = order.lineIds;
  await save(order, [line, [["C-1", 10]]]);
  await save(order, [line, [["C-1", 10]]]);
  await assert.rejects(save(order, [line, [["C-2", 10]]]), refused(409, /changed after you opened/));
  assert.deepEqual(await held(line), [["C-1", 10, null]]);
  assert.equal((await batchHistory(stage, { orderId: order.id })).length, 1);
});

test("a known batch brings its color, and one line cannot change it", async () => {
  const [one, two] = [await addOrder([products[0], 5]), await addOrder([products[0], 5], [products[1], 5])];
  await save(one, [one.lineIds[0], [["K-1", 5]]]);
  await save(two, [two.lineIds[0], [["K-1", 5, "Green lid / silver crimp"]]]);
  assert.deepEqual(await held(one.lineIds[0]), [["K-1", 5, "Green lid / silver crimp"]]);
  await assert.rejects(save(one, [one.lineIds[0], [["K-1", 4, "Red"]], [["K-1", 5]]]), refused(409, /already has the lid\/crimp color/));
  // The same number on another product is another batch.
  await save(two, [two.lineIds[1], [["K-1", 5, "Red"]]]);
  assert.deepEqual((await listBatches(stage)).filter((batch) => batch.batch_number === "K-1").map((batch) => batch.lid_crimp_color).sort(), ["Green lid / silver crimp", "Red"]);
});

test("a color change shows on every order, and history keeps the old color", async () => {
  const order = await addOrder([products[0], 5]);
  await save(order, [order.lineIds[0], [["H-1", 5, "Green"]]]);
  const batchId = (await listBatches(stage)).find((batch) => batch.batch_number === "H-1").id;
  await saveBatchColor({ stage, batchId, by, color: "Gold", expected: "Green" });
  await assert.rejects(saveBatchColor({ stage, batchId, by, color: "Red", expected: "Green" }), refused(409, /color changed/));
  assert.deepEqual(await held(order.lineIds[0]), [["H-1", 5, "Gold"]]);
  for (const subject of [{ orderId: order.id }, { batchId }]) {
    const [color, line] = await batchHistory(stage, subject);
    assert.deepEqual([color.kind, color.batch_number, color.old_value, color.new_value], ["color", "H-1", "Green", "Gold"]);
    assert.equal(line.new_value[0].lid_crimp_color, "Green");
  }
  await assert.rejects(sql("update batch_history set changed_by = 'x'"), /cannot be changed/);
  await assert.rejects(sql("delete from batch_history"), /cannot be changed/);
});

test("cancelled orders, other orders' lines and other stages are refused", async () => {
  const [one, two] = [await addOrder([products[0], 5]), await addOrder([products[0], 5])];
  await assert.rejects(save(one, [two.lineIds[0], [["X-1", 5]]]), refused(404, /line was not found/));
  await sql("update orders set status = 'cancelled' where id = $1", [one.id]);
  await assert.rejects(save(one, [one.lineIds[0], [["X-1", 5]]]), refused(409, /cancelled/));
  await assert.rejects(
    transaction((query) => saveLineBatches(query, { stage: "preview", orderId: two.id, by, changes: [{ lineId: two.lineIds[0], entries: pairs([["X-1", 5]]), expected: [] }] })),
    refused(404, /Unknown order/),
  );
});
