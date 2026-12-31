// The warehouse ledger. A product's on hand is the sum of its movements; nothing is edited
// in place, so every correction is a new row.
import { batchNumberProblem, normalizeBatchNumber } from "./batch-rules";
import { batchesByLine } from "./batches";
import { sql, transaction, type Query } from "./db";
import {
  countAdjustment,
  shippedDeltas,
  shippedKey,
  wantedShipped,
  type Movement,
  type MovementInput,
  type MovementKind,
  type ShippedKey,
  type StockItem,
} from "./inventory-rules";

// A refusal to show the admin. Thrown inside the transaction, so nothing is saved.
export class InventoryProblem extends Error {
  status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

type MovementRow = {
  id: string | number;
  product_id: string | number;
  batch_number: string | null;
  quantity: string | number;
  kind: MovementKind;
  note: string | null;
  order_id: string | number | null;
  created_by: string;
  created_at: string | Date;
};

const MOVEMENT_SELECT = `
  select m.id, m.product_id, b.batch_number, m.quantity, m.kind, m.note, l.order_id, m.created_by, m.created_at
  from inventory_movements m
  left join batches b on b.id = m.batch_id
  left join order_lines l on l.id = m.order_line_id`;

function mapMovement(row: MovementRow): Movement {
  return {
    id: Number(row.id),
    product_id: Number(row.product_id),
    batch_number: row.batch_number,
    quantity: Number(row.quantity),
    kind: row.kind,
    note: row.note,
    order_id: row.order_id === null ? null : Number(row.order_id),
    created_by: row.created_by,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

// products.hidden comes from a separate change that may not be applied yet.
export async function productsHaveHidden(query: Query = sql): Promise<boolean> {
  const rows = await query(
    `select 1 from information_schema.columns
     where table_schema = current_schema() and table_name = 'products' and column_name = 'hidden'`,
  );
  return rows.length > 0;
}

export async function listStock(stage: string): Promise<StockItem[]> {
  const hidden = await productsHaveHidden();
  const rows = await sql<{
    id: string | number;
    name: string | null;
    sku: string | null;
    unit: string | null;
    hidden: boolean | null;
    on_hand: string | number;
    low_stock_threshold: number | null;
  }>(
    `select p.id, p.name, p.sku, p.unit, ${hidden ? "p.hidden" : "null::boolean as hidden"},
       coalesce(m.on_hand, 0) as on_hand, s.low_stock_threshold
     from products p
     left join (
       select product_id, sum(quantity) as on_hand from inventory_movements where app_stage = $1 group by product_id
     ) m on m.product_id = p.id
     left join inventory_settings s on s.app_stage = $1 and s.product_id = p.id
     where p.app_stage = $1
     order by lower(coalesce(p.name, '')), p.id`,
    [stage],
  );
  const last = await sql<MovementRow>(
    `select distinct on (m.product_id) m.id, m.product_id, b.batch_number, m.quantity, m.kind, m.note, l.order_id,
       m.created_by, m.created_at
     from inventory_movements m
     left join batches b on b.id = m.batch_id
     left join order_lines l on l.id = m.order_line_id
     where m.app_stage = $1
     order by m.product_id, m.id desc`,
    [stage],
  );
  const lastByProduct = new Map(last.map((row) => [Number(row.product_id), mapMovement(row)]));
  return rows.map((row) => ({
    product_id: Number(row.id),
    name: row.name,
    sku: row.sku,
    unit: row.unit,
    hidden: row.hidden,
    on_hand: Number(row.on_hand),
    low_stock_threshold: row.low_stock_threshold === null ? null : Number(row.low_stock_threshold),
    last_movement: lastByProduct.get(Number(row.id)) ?? null,
  }));
}

export async function productHistory(stage: string, productId: number, limit = 200): Promise<Movement[]> {
  const rows = await sql<MovementRow>(
    `${MOVEMENT_SELECT}
     where m.app_stage = $1 and m.product_id = $2
     order by m.id desc
     limit $3`,
    [stage, productId, limit],
  );
  return rows.map(mapMovement);
}

export async function allMovements(
  stage: string,
  productId: number | null = null,
): Promise<(Movement & { product_name: string | null; sku: string | null })[]> {
  const rows = await sql<MovementRow & { product_name: string | null; sku: string | null }>(
    `select m.id, m.product_id, b.batch_number, m.quantity, m.kind, m.note, l.order_id, m.created_by, m.created_at,
       p.name as product_name, p.sku
     from inventory_movements m
     join products p on p.id = m.product_id
     left join batches b on b.id = m.batch_id
     left join order_lines l on l.id = m.order_line_id
     where m.app_stage = $1 and ($2::bigint is null or m.product_id = $2)
     order by m.id asc`,
    [stage, productId],
  );
  return rows.map((row) => ({ ...mapMovement(row), product_name: row.product_name, sku: row.sku }));
}

// Locks the products, in id order so two writers cannot deadlock, until the transaction ends.
async function lockProducts(query: Query, stage: string, ids: number[]): Promise<void> {
  const unique = [...new Set(ids)].sort((a, b) => a - b);
  if (unique.length === 0) return;
  const rows = await query(`select id from products where app_stage = $1 and id = any($2::bigint[]) order by id for update`, [
    stage,
    unique,
  ]);
  if (rows.length !== unique.length) throw new InventoryProblem(404, "That product was not found.");
}

async function onHand(query: Query, stage: string, productId: number): Promise<number> {
  const rows = await query<{ total: string | number | null }>(
    `select sum(quantity) as total from inventory_movements where app_stage = $1 and product_id = $2`,
    [stage, productId],
  );
  return Number(rows[0]?.total ?? 0);
}

async function insertMovement(
  query: Query,
  row: {
    stage: string;
    productId: number;
    batchId: number | null;
    quantity: number;
    kind: MovementKind;
    note: string | null;
    lineId: number | null;
    by: string;
  },
): Promise<void> {
  await query(
    `insert into inventory_movements (app_stage, product_id, batch_id, quantity, kind, note, order_line_id, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [row.stage, row.productId, row.batchId, row.quantity, row.kind, row.note, row.lineId, row.by],
  );
}

// Finds or creates the batch. Its lid/crimp color is left as it is.
async function batchFor(query: Query, stage: string, productId: number, raw: string): Promise<number> {
  const number = normalizeBatchNumber(raw);
  const problem = batchNumberProblem(number);
  if (problem) throw new InventoryProblem(400, problem);
  await query(
    `insert into batches (app_stage, product_id, batch_number) values ($1, $2, $3)
     on conflict (app_stage, product_id, batch_number) do nothing`,
    [stage, productId, number],
  );
  const rows = await query<{ id: string | number }>(
    `select id from batches where app_stage = $1 and product_id = $2 and batch_number = $3`,
    [stage, productId, number],
  );
  return Number(rows[0].id);
}

export async function recordMovement(stage: string, input: MovementInput, by: string): Promise<{ onHand: number }> {
  return transaction(async (query) => {
    await lockProducts(query, stage, [input.productId]);
    const batchId = input.batchNumber ? await batchFor(query, stage, input.productId, input.batchNumber) : null;
    await insertMovement(query, {
      stage,
      productId: input.productId,
      batchId,
      quantity: input.quantity,
      kind: input.kind,
      note: input.note,
      lineId: null,
      by,
    });
    return { onHand: await onHand(query, stage, input.productId) };
  });
}

// Writes the difference between the count and the ledger as one adjustment.
export async function recordCount(
  stage: string,
  input: { productId: number; counted: number; note: string | null },
  by: string,
): Promise<{ adjustment: number; onHand: number }> {
  return transaction(async (query) => {
    await lockProducts(query, stage, [input.productId]);
    const before = await onHand(query, stage, input.productId);
    const adjustment = countAdjustment(before, input.counted);
    if (adjustment !== 0) {
      const note = [`Counted ${input.counted} (ledger had ${before})`, input.note].filter(Boolean).join(". ");
      await insertMovement(query, {
        stage,
        productId: input.productId,
        batchId: null,
        quantity: adjustment,
        kind: "adjust",
        note,
        lineId: null,
        by,
      });
    }
    return { adjustment, onHand: input.counted };
  });
}

export async function setThreshold(stage: string, productId: number, threshold: number | null): Promise<boolean> {
  const rows = await sql(
    `insert into inventory_settings (app_stage, product_id, low_stock_threshold)
     select p.app_stage, p.id, $3::integer from products p where p.app_stage = $1 and p.id = $2
     on conflict (app_stage, product_id) do update set low_stock_threshold = excluded.low_stock_threshold, updated_at = now()
     returning product_id`,
    [stage, productId, threshold],
  );
  return rows.length > 0;
}

/**
 * Makes the order's shipped movements match the order: one negative row per line (and batch)
 * while it is shipped and not cancelled, netted back to zero when it is not. Run it in the
 * transaction that changed the order, after the change. Safe to run any number of times.
 */
export async function syncShippedMovements(query: Query, stage: string, orderId: number, by: string): Promise<number> {
  const orders = await query<{ status: string; shipped: boolean }>(
    `select o.status, exists (select 1 from order_shipments s where s.order_id = o.id) as shipped
     from orders o where o.app_stage = $1 and o.id = $2 for update of o`,
    [stage, orderId],
  );
  const order = orders[0];
  if (!order) return 0;
  const lines = await query<{ id: string | number; product_id: string | number | null; quantity: string | number }>(
    `select l.id, p.id as product_id, l.quantity
     from order_lines l
     left join products p on p.id = l.product_id and p.app_stage = $1
     where l.order_id = $2`,
    [stage, orderId],
  );
  if (lines.length === 0) return 0;
  const batches = await batchesByLine(stage, orderId, query);
  const active = order.shipped && order.status !== "cancelled";
  const wanted = wantedShipped(
    lines.map((line) => ({
      id: Number(line.id),
      product_id: line.product_id === null ? null : Number(line.product_id),
      quantity: Number(line.quantity),
      batches: (batches.get(Number(line.id)) ?? []).map((batch) => ({ batch_id: batch.batch_id, quantity: batch.quantity })),
    })),
    active,
  );
  const heldRows = await query<{
    order_line_id: string | number;
    product_id: string | number;
    batch_id: string | number | null;
    quantity: string | number;
  }>(
    `select order_line_id, product_id, batch_id, sum(quantity) as quantity
     from inventory_movements
     where app_stage = $1 and kind = 'shipped' and order_line_id = any($2::bigint[])
     group by order_line_id, product_id, batch_id`,
    [stage, lines.map((line) => Number(line.id))],
  );
  const held = new Map<string, ShippedKey & { quantity: number }>();
  for (const row of heldRows) {
    const key = {
      lineId: Number(row.order_line_id),
      productId: Number(row.product_id),
      batchId: row.batch_id === null ? null : Number(row.batch_id),
    };
    held.set(shippedKey(key), { ...key, quantity: Number(row.quantity) });
  }
  const deltas = shippedDeltas(wanted, held);
  if (deltas.length === 0) return 0;
  await lockProducts(query, stage, deltas.map((delta) => delta.productId));
  const reason = active
    ? null
    : order.status === "cancelled"
      ? `Order ${orderId} cancelled after shipping: reversed`
      : `Order ${orderId} back to not shipped: reversed`;
  for (const delta of deltas) {
    await insertMovement(query, {
      stage,
      productId: delta.productId,
      batchId: delta.batchId,
      quantity: delta.quantity,
      kind: "shipped",
      note: reason ?? (delta.quantity < 0 ? `Order ${orderId} shipped` : `Order ${orderId} batch numbers changed`),
      lineId: delta.lineId,
      by,
    });
  }
  return deltas.length;
}

// Sets each product's on hand to ShipStation's count with one "ShipStation sync" row. The
// difference is worked out here, against the ledger as it is now, not as it was previewed.
export async function applyShipStationCounts(
  stage: string,
  counts: { productId: number; onHand: number }[],
  by: string,
): Promise<{ written: number }> {
  return transaction(async (query) => {
    await lockProducts(query, stage, counts.map((count) => count.productId));
    let written = 0;
    for (const count of counts) {
      const before = await onHand(query, stage, count.productId);
      const quantity = count.onHand - before;
      if (quantity === 0) continue;
      await insertMovement(query, {
        stage,
        productId: count.productId,
        batchId: null,
        quantity,
        kind: "shipstation",
        note: `ShipStation on hand ${count.onHand} (ledger had ${before})`,
        lineId: null,
        by,
      });
      written += 1;
    }
    return { written };
  });
}
