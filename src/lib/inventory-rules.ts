// Inventory ledger rules shared by the server and the Inventory tab. Safe to import in client
// components: it reads no database.
import { orderStanding } from "./order-status";
import type { Order } from "./types";

export type MovementKind = "receive" | "adjust" | "shipped" | "damaged" | "shipstation";

export const MOVEMENT_KINDS: { id: MovementKind; label: string }[] = [
  { id: "receive", label: "Received" },
  { id: "adjust", label: "Adjust / count" },
  { id: "shipped", label: "Shipped order" },
  { id: "damaged", label: "Damaged / sample" },
  { id: "shipstation", label: "ShipStation sync" },
];

export const NOTE_MAX = 500;
export const QUANTITY_MAX = 1_000_000;

export function kindLabel(kind: MovementKind): string {
  return MOVEMENT_KINDS.find((entry) => entry.id === kind)?.label ?? kind;
}

export type Movement = {
  id: number;
  product_id: number;
  batch_number: string | null;
  quantity: number;
  kind: MovementKind;
  note: string | null;
  order_id: number | null;
  created_by: string;
  created_at: string;
};

export type StockItem = {
  product_id: number;
  name: string | null;
  sku: string | null;
  unit: string | null;
  // Null when the products table has no hidden column yet.
  hidden: boolean | null;
  on_hand: number;
  low_stock_threshold: number | null;
  last_movement: Movement | null;
};

export type Committed = { units: number; orders: number };

// Ordered but not shipped: every line of an order that is not cancelled and has no shipment.
export function committedByProduct(orders: Order[]): Map<number, Committed> {
  const committed = new Map<number, Committed>();
  for (const order of orders) {
    if (order.status === "cancelled" || order.shipment) continue;
    const seen = new Set<number>();
    for (const line of order.lines) {
      if (line.product_id === null) continue;
      const entry = committed.get(line.product_id) ?? { units: 0, orders: 0 };
      entry.units += line.quantity;
      if (!seen.has(line.product_id)) entry.orders += 1;
      seen.add(line.product_id);
      committed.set(line.product_id, entry);
    }
  }
  return committed;
}

export type StockRow = StockItem & { committed: number; open_orders: number; available: number; low: boolean };

export function stockRows(items: StockItem[], committed: Map<number, Committed>): StockRow[] {
  return items.map((item) => {
    const entry = committed.get(item.product_id) ?? { units: 0, orders: 0 };
    const available = item.on_hand - entry.units;
    return {
      ...item,
      committed: entry.units,
      open_orders: entry.orders,
      available,
      low: item.low_stock_threshold !== null && available <= item.low_stock_threshold,
    };
  });
}

// The adjustment a count writes: what was counted minus what the ledger holds.
export function countAdjustment(onHand: number, counted: number): number {
  return counted - onHand;
}

export type OverviewBucket = { count: number; cents: number; unpriced: number };

export type OrderOverview = {
  outstanding: OverviewBucket;
  unpaid: OverviewBucket;
  paidNotShipped: OverviewBucket;
  shippedWeek: OverviewBucket;
  shippedMonth: OverviewBucket;
  weekStart: string;
  monthStart: string;
};

// Weeks start on Monday. `today` is a Chicago calendar day, YYYY-MM-DD.
export function periodStarts(today: string): { weekStart: string; monthStart: string } {
  const date = new Date(`${today}T00:00:00Z`);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - sinceMonday);
  return { weekStart: date.toISOString().slice(0, 10), monthStart: `${today.slice(0, 8)}01` };
}

// Same rules as the Orders tab. Unpaid sums what is still owed; the rest sum order totals.
export function orderOverview(orders: Order[], today: string): OrderOverview {
  const { weekStart, monthStart } = periodStarts(today);
  const empty = (): OverviewBucket => ({ count: 0, cents: 0, unpriced: 0 });
  const overview: OrderOverview = {
    outstanding: empty(),
    unpaid: empty(),
    paidNotShipped: empty(),
    shippedWeek: empty(),
    shippedMonth: empty(),
    weekStart,
    monthStart,
  };
  const add = (bucket: OverviewBucket, cents: number | null) => {
    bucket.count += 1;
    if (cents === null) bucket.unpriced += 1;
    else bucket.cents += cents;
  };
  for (const order of orders) {
    const standing = orderStanding(order);
    if (standing.cancelled) continue;
    const paid = standing.payment === "paid";
    if (!paid || !standing.shipped) add(overview.outstanding, standing.totalCents);
    if (!paid) add(overview.unpaid, standing.owedCents);
    if (paid && !standing.shipped) add(overview.paidNotShipped, standing.totalCents);
    const shippedOn = order.shipment?.shipped_on;
    if (shippedOn && shippedOn >= weekStart && shippedOn <= today) add(overview.shippedWeek, standing.totalCents);
    if (shippedOn && shippedOn >= monthStart && shippedOn <= today) add(overview.shippedMonth, standing.totalCents);
  }
  return overview;
}

// Shipped rows are keyed by order line and batch ("" for units with no batch number).
export type ShippedKey = { lineId: number; productId: number; batchId: number | null };

export function shippedKey(key: ShippedKey): string {
  return `${key.lineId}:${key.batchId ?? ""}`;
}

export type ShippedLine = {
  id: number;
  product_id: number | null;
  quantity: number;
  batches: { batch_id: number; quantity: number }[];
};

// What the ledger should hold for an order's lines, as positive units shipped. Empty when
// the order is not shipped or is cancelled. Units without a batch number get a null batch.
export function wantedShipped(lines: ShippedLine[], active: boolean): Map<string, ShippedKey & { units: number }> {
  const wanted = new Map<string, ShippedKey & { units: number }>();
  if (!active) return wanted;
  for (const line of lines) {
    if (line.product_id === null) continue;
    let rest = line.quantity;
    for (const batch of line.batches) {
      const units = Math.min(batch.quantity, rest);
      if (units <= 0) continue;
      rest -= units;
      const key = { lineId: line.id, productId: line.product_id, batchId: batch.batch_id };
      wanted.set(shippedKey(key), { ...key, units });
    }
    if (rest > 0) {
      const key = { lineId: line.id, productId: line.product_id, batchId: null };
      wanted.set(shippedKey(key), { ...key, units: rest });
    }
  }
  return wanted;
}

// The rows to write so the ledger matches `wanted`. `held` is the current net quantity per
// key, negative for units shipped. Running it again with the result applied writes nothing.
export function shippedDeltas(
  wanted: Map<string, ShippedKey & { units: number }>,
  held: Map<string, ShippedKey & { quantity: number }>,
): (ShippedKey & { quantity: number })[] {
  const deltas: (ShippedKey & { quantity: number })[] = [];
  const keys = [...new Set([...wanted.keys(), ...held.keys()])].sort();
  for (const key of keys) {
    const want = wanted.get(key);
    const have = held.get(key);
    const quantity = -(want?.units ?? 0) - (have?.quantity ?? 0);
    if (quantity === 0) continue;
    const base = (want ?? have)!;
    deltas.push({ lineId: base.lineId, productId: base.productId, batchId: base.batchId, quantity });
  }
  return deltas;
}

export type ShipStationSku = {
  sku: string;
  on_hand: number;
  allocated: number;
  available: number;
  warehouses: string[];
};

export type SyncRow = {
  product_id: number;
  name: string | null;
  sku: string;
  shipstation: ShipStationSku;
  ledger: number;
  difference: number;
};

export type SyncPlan = {
  rows: SyncRow[];
  // ShipStation SKUs with no product, or with more than one product using that SKU.
  unmatched: (ShipStationSku & { reason: "no_product" | "ambiguous" })[];
  // Products with a SKU that ShipStation did not list.
  missing: { product_id: number; name: string | null; sku: string }[];
};

export function normalizeSku(sku: string): string {
  return sku.trim().toUpperCase();
}

export function planSync(
  products: { product_id: number; name: string | null; sku: string | null; on_hand: number }[],
  inventory: ShipStationSku[],
): SyncPlan {
  const bySku = new Map<string, typeof products>();
  for (const product of products) {
    if (!product.sku || product.sku.trim() === "") continue;
    const key = normalizeSku(product.sku);
    bySku.set(key, [...(bySku.get(key) ?? []), product]);
  }
  const plan: SyncPlan = { rows: [], unmatched: [], missing: [] };
  const listed = new Set<string>();
  for (const item of inventory) {
    const key = normalizeSku(item.sku);
    listed.add(key);
    const matches = bySku.get(key) ?? [];
    if (matches.length !== 1) {
      plan.unmatched.push({ ...item, reason: matches.length === 0 ? "no_product" : "ambiguous" });
      continue;
    }
    const product = matches[0];
    plan.rows.push({
      product_id: product.product_id,
      name: product.name,
      sku: product.sku!,
      shipstation: item,
      ledger: product.on_hand,
      difference: item.on_hand - product.on_hand,
    });
  }
  for (const [key, matches] of bySku) {
    if (listed.has(key)) continue;
    for (const product of matches) plan.missing.push({ product_id: product.product_id, name: product.name, sku: product.sku! });
  }
  return plan;
}

// A spreadsheet runs text that starts with = + - @ as a formula, so such text is quoted.
function csvCell(value: string | number | null): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function ledgerCsv(rows: (Movement & { product_name: string | null; sku: string | null })[]): string {
  const header = ["Date (UTC)", "Product", "SKU", "Batch", "Quantity", "Type", "Order", "Note", "Admin"];
  const lines = rows.map((row) =>
    [
      row.created_at,
      row.product_name,
      row.sku,
      row.batch_number,
      row.quantity,
      kindLabel(row.kind),
      row.order_id,
      row.note,
      row.created_by,
    ]
      .map(csvCell)
      .join(","),
  );
  return `${[header.join(","), ...lines].join("\r\n")}\r\n`;
}

export type MovementInput = {
  productId: number;
  kind: "receive" | "damaged" | "adjust";
  quantity: number;
  batchNumber: string | null;
  note: string | null;
};

export function parseNote(value: unknown): { note: string | null } | { error: string } {
  if (value === undefined || value === null) return { note: null };
  if (typeof value !== "string") return { error: "The note must be text." };
  const note = value.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (note.length > NOTE_MAX) return { error: `A note can have at most ${NOTE_MAX} characters.` };
  return { note: note === "" ? null : note };
}

export function parseWhole(value: unknown, label: string, { min, max }: { min: number; max: number }): number | { error: string } {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number)) return { error: `Enter the ${label} as a whole number.` };
  if (number < min || number > max) return { error: `The ${label} must be between ${min} and ${max}.` };
  return number;
}

// Received and damaged quantities are typed as positive numbers; damaged is stored negative.
// A manual adjustment carries its own sign.
export function parseMovement(body: Record<string, unknown>): MovementInput | { error: string } {
  const productId = body.productId;
  if (typeof productId !== "number" || !Number.isSafeInteger(productId) || productId < 1) return { error: "Choose a product." };
  const kind = body.kind;
  if (kind !== "receive" && kind !== "damaged" && kind !== "adjust") return { error: "Choose the type of movement." };
  const quantity =
    kind === "adjust"
      ? parseWhole(body.quantity, "adjustment", { min: -QUANTITY_MAX, max: QUANTITY_MAX })
      : parseWhole(body.quantity, "quantity", { min: 1, max: QUANTITY_MAX });
  if (typeof quantity !== "number") return quantity;
  if (quantity === 0) return { error: "An adjustment of zero changes nothing." };
  const note = parseNote(body.note);
  if ("error" in note) return note;
  if (body.batchNumber !== undefined && body.batchNumber !== null && typeof body.batchNumber !== "string") {
    return { error: "The batch number must be text." };
  }
  const batchNumber = typeof body.batchNumber === "string" && body.batchNumber.trim() !== "" ? body.batchNumber : null;
  return { productId, kind, quantity: kind === "damaged" ? -quantity : quantity, batchNumber, note: note.note };
}
