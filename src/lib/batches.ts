import { sameBatches, type LineBatchChange } from "./batch-rules";
import { sql, transaction, type Query } from "./db";
import type { Batch, BatchHistoryEntry, LineBatch } from "./types";

// A refusal to show the operator. Thrown inside the transaction, so nothing is saved.
export class BatchProblem extends Error {
  status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

type LineBatchRow = {
  order_line_id: string | number;
  batch_id: string | number;
  batch_number: string;
  lid_crimp_color: string | null;
  quantity: string | number;
};

/** The batches on each order line, by order line id. Pass an order id to read one order. */
export async function batchesByLine(
  stage: string,
  orderId: number | null = null,
  query: Query = sql,
): Promise<Map<number, LineBatch[]>> {
  const rows = await query<LineBatchRow>(
    `select e.order_line_id, e.batch_id, b.batch_number, b.lid_crimp_color, e.quantity
     from order_line_batches e
     join batches b on b.id = e.batch_id
     join order_lines l on l.id = e.order_line_id
     join orders o on o.id = l.order_id
     where o.app_stage = $1 and ($2::bigint is null or o.id = $2)
     order by e.order_line_id, b.batch_number`,
    [stage, orderId],
  );
  const byLine = new Map<number, LineBatch[]>();
  for (const row of rows) {
    const lineId = Number(row.order_line_id);
    const list = byLine.get(lineId) ?? [];
    list.push({
      batch_id: Number(row.batch_id),
      batch_number: row.batch_number,
      lid_crimp_color: row.lid_crimp_color,
      quantity: Number(row.quantity),
    });
    byLine.set(lineId, list);
  }
  return byLine;
}

export async function listBatches(stage: string): Promise<Batch[]> {
  const rows = await sql<Omit<Batch, "id" | "product_id"> & { id: string | number; product_id: string | number }>(
    `select b.id, b.product_id, p.name as product_name, p.sku, b.batch_number, b.lid_crimp_color
     from batches b
     join products p on p.id = b.product_id
     where b.app_stage = $1
     order by p.name, p.id, b.batch_number`,
    [stage],
  );
  return rows.map((row) => ({ ...row, id: Number(row.id), product_id: Number(row.product_id) }));
}

async function addHistory(
  query: Query,
  entry: { stage: string; by: string; lineId?: number; batchId?: number; before: unknown; after: unknown },
): Promise<void> {
  await query(
    `insert into batch_history (app_stage, order_line_id, batch_id, old_value, new_value, changed_by)
     values ($1, $2, $3, $4::text::jsonb, $5::text::jsonb, $6)`,
    [
      entry.stage,
      entry.lineId ?? null,
      entry.batchId ?? null,
      JSON.stringify(entry.before),
      JSON.stringify(entry.after),
      entry.by,
    ],
  );
}

// Finds or creates the batch and locks it. A known batch keeps its color: only a missing
// one is filled in here, and changing one is its own action.
async function claimBatch(
  query: Query,
  input: { stage: string; by: string; productId: number; number: string; color: string | null },
): Promise<number> {
  const { stage, by, productId, number, color } = input;
  await query(
    `insert into batches (app_stage, product_id, batch_number, lid_crimp_color)
     values ($1, $2, $3, $4)
     on conflict (app_stage, product_id, batch_number) do nothing`,
    [stage, productId, number, color],
  );
  const rows = await query<{ id: string | number; lid_crimp_color: string | null }>(
    `select id, lid_crimp_color from batches
     where app_stage = $1 and product_id = $2 and batch_number = $3
     for update`,
    [stage, productId, number],
  );
  const id = Number(rows[0].id);
  const known = rows[0].lid_crimp_color;
  if (color === null || known?.toLowerCase() === color.toLowerCase()) return id;
  if (known !== null) {
    throw new BatchProblem(
      409,
      `Batch ${number} already has the lid/crimp color “${known}”. To change it for every order, use Batch records.`,
    );
  }
  await query(`update batches set lid_crimp_color = $2, updated_at = now() where id = $1`, [id, color]);
  await addHistory(query, { stage, by, batchId: id, before: null, after: color });
  return id;
}

/** Saves every line or none. Run it in a transaction, and throw a BatchProblem to refuse. */
export async function saveLineBatches(
  query: Query,
  input: { stage: string; orderId: number; by: string; changes: LineBatchChange[] },
): Promise<void> {
  const { stage, orderId, by, changes } = input;
  // The order row is the lock: two edits of one order run one after the other.
  const orders = await query<{ status: string }>(
    `select status from orders where app_stage = $1 and id = $2 for update`,
    [stage, orderId],
  );
  if (orders.length === 0) throw new BatchProblem(404, "Unknown order.");
  if (orders[0].status === "cancelled") {
    throw new BatchProblem(409, "This order is cancelled. Restore it before changing batches.");
  }

  const lines = await query<{
    id: string | number;
    product_id: string | number | null;
    product_name: string | null;
    quantity: string | number;
  }>(
    `select l.id, p.id as product_id, l.product_name, l.quantity
     from order_lines l
     left join products p on p.id = l.product_id and p.app_stage = $1
     where l.order_id = $2`,
    [stage, orderId],
  );
  const lineById = new Map(lines.map((line) => [Number(line.id), line]));
  const current = await batchesByLine(stage, orderId, query);

  const pending: { change: LineBatchChange; productId: number; before: LineBatch[] }[] = [];
  for (const change of changes) {
    const line = lineById.get(change.lineId);
    if (!line) throw new BatchProblem(404, "That order line was not found.");
    const name = line.product_name || "Untitled product";
    const before = current.get(change.lineId) ?? [];
    const held = before.map((entry) => ({ number: entry.batch_number, quantity: entry.quantity }));
    const unchanged = sameBatches(held, change.entries);
    // A line already at the requested batches is a repeat of a save whose reply was lost.
    if (!unchanged && !sameBatches(held, change.expected)) {
      throw new BatchProblem(409, `The batches for ${name} changed after you opened this form. Close it and check them first.`);
    }
    if (change.entries.length === 0) {
      if (!unchanged) pending.push({ change, productId: 0, before });
      continue;
    }
    if (line.product_id === null) {
      throw new BatchProblem(400, `${name} is not linked to a catalog product, so it cannot have batches.`);
    }
    const total = change.entries.reduce((sum, entry) => sum + entry.quantity, 0);
    if (total > Number(line.quantity)) {
      throw new BatchProblem(400, `The batches for ${name} add up to ${total}, but the order has ${Number(line.quantity)}.`);
    }
    pending.push({ change, productId: Number(line.product_id), before });
  }

  // Batches are locked in one fixed order, so two orders sharing batches cannot deadlock.
  const wanted = pending
    .flatMap(({ change, productId }) => change.entries.map((entry) => ({ ...entry, productId, key: `${productId}:${entry.number}` })))
    .sort((a, b) => a.productId - b.productId || (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));
  const batchIds = new Map<string, number>();
  for (const entry of wanted) {
    batchIds.set(entry.key, await claimBatch(query, { stage, by, ...entry }));
  }

  for (const { change, productId, before } of pending) {
    const ids = change.entries.map((entry) => batchIds.get(`${productId}:${entry.number}`)!);
    const held = before.map((entry) => ({ number: entry.batch_number, quantity: entry.quantity }));
    if (sameBatches(held, change.entries)) continue;
    await query(`delete from order_line_batches where order_line_id = $1 and batch_id <> all($2::bigint[])`, [
      change.lineId,
      ids,
    ]);
    await query(
      `insert into order_line_batches (order_line_id, batch_id, quantity)
       select $1::bigint, entry.batch_id, entry.quantity
       from unnest($2::bigint[], $3::integer[]) as entry (batch_id, quantity)
       on conflict (order_line_id, batch_id) do update set quantity = excluded.quantity, updated_at = now()
       where order_line_batches.quantity <> excluded.quantity`,
      [change.lineId, ids, change.entries.map((entry) => entry.quantity)],
    );
    const after = (await batchesByLine(stage, orderId, query)).get(change.lineId) ?? [];
    await addHistory(query, { stage, by, lineId: change.lineId, before, after });
  }
}

/** Changes the color of a batch for every order that has it, and keeps the old one in history. */
export async function saveBatchColor(input: {
  stage: string;
  batchId: number;
  by: string;
  color: string | null;
  expected: string | null;
}): Promise<void> {
  const { stage, batchId, by, color, expected } = input;
  await transaction(async (query) => {
    const rows = await query<{ lid_crimp_color: string | null }>(
      `select lid_crimp_color from batches where app_stage = $1 and id = $2 for update`,
      [stage, batchId],
    );
    if (rows.length === 0) throw new BatchProblem(404, "Unknown batch.");
    const before = rows[0].lid_crimp_color;
    if (before === color) return;
    if (before !== expected) {
      throw new BatchProblem(409, "This color changed after you opened it. Reload the page and check it first.");
    }
    await query(`update batches set lid_crimp_color = $2, updated_at = now() where id = $1`, [batchId, color]);
    await addHistory(query, { stage, by, batchId, before, after: color });
  });
}

type HistoryRow = {
  id: string | number;
  changed_at: string | Date;
  changed_by: string;
  order_id: string | number | null;
  product_name: string | null;
  batch_number: string | null;
  old_value: unknown;
  new_value: unknown;
};

/**
 * Newest first. For an order: its line changes, and color changes of the batches it has now.
 * For a batch: its color changes, and every line change that added, removed or kept it.
 */
export async function batchHistory(
  stage: string,
  subject: { orderId: number } | { batchId: number },
): Promise<BatchHistoryEntry[]> {
  const byOrder = "orderId" in subject;
  const rows = await sql<HistoryRow>(
    `select h.id, h.changed_at, h.changed_by, l.order_id, coalesce(l.product_name, p.name) as product_name,
       b.batch_number, h.old_value, h.new_value
     from batch_history h
     left join order_lines l on l.id = h.order_line_id
     left join batches b on b.id = h.batch_id
     left join products p on p.id = b.product_id
     where h.app_stage = $1 and ${
       byOrder
         ? `(l.order_id = $2 or h.batch_id in (
              select e.batch_id from order_line_batches e join order_lines el on el.id = e.order_line_id where el.order_id = $2))`
         : `(h.batch_id = $2
             or h.new_value @> jsonb_build_array(jsonb_build_object('batch_id', $2::bigint))
             or h.old_value @> jsonb_build_array(jsonb_build_object('batch_id', $2::bigint)))`
     }
     order by h.id desc`,
    [stage, byOrder ? subject.orderId : subject.batchId],
  );
  return rows.map((row) => {
    const shared = {
      id: Number(row.id),
      changed_at: row.changed_at instanceof Date ? row.changed_at.toISOString() : String(row.changed_at),
      changed_by: row.changed_by,
      order_id: row.order_id === null ? null : Number(row.order_id),
      product_name: row.product_name,
    };
    return row.batch_number === null
      ? { ...shared, kind: "line", old_value: row.old_value as LineBatch[], new_value: row.new_value as LineBatch[] }
      : {
          ...shared,
          kind: "color",
          batch_number: row.batch_number,
          old_value: row.old_value as string | null,
          new_value: row.new_value as string | null,
        };
  });
}
