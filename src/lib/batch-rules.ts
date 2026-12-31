// Batch number rules shared by the server and the admin forms. Safe to import in client
// components: it reads no database.
import type { Batch, LineBatch, Order } from "./types";

export const BATCH_NUMBER_MAX = 40;
export const BATCH_COLOR_MAX = 40;
export const BATCHES_PER_LINE = 20;

export type BatchEntry = { number: string; quantity: number; color: string | null };
export type LineBatchChange = {
  lineId: number;
  entries: BatchEntry[];
  // What the line held when the form was opened, so a change made elsewhere is not lost.
  expected: { number: string; quantity: number }[];
};

// Upper case with single spaces, so "b-101 " and "B-101" are one batch.
export function normalizeBatchNumber(value: string): string {
  return value.trim().replace(/\s+/g, " ").toUpperCase();
}

export function batchNumberProblem(number: string): string | null {
  if (number === "") return "Enter the batch number.";
  if (number.length > BATCH_NUMBER_MAX) return `A batch number can have at most ${BATCH_NUMBER_MAX} characters.`;
  if (!/^[A-Z0-9][A-Z0-9 ./-]*$/.test(number)) {
    return "A batch number can use letters, digits, spaces, dashes, slashes and dots, and starts with a letter or digit.";
  }
  return null;
}

export function parseColor(value: unknown): { color: string | null } | { error: string } {
  if (value === undefined || value === null) return { color: null };
  if (typeof value !== "string") return { error: "The lid/crimp color must be text." };
  const color = value.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (color.length > BATCH_COLOR_MAX) return { error: `The lid/crimp color can have at most ${BATCH_COLOR_MAX} characters.` };
  return { color: color === "" ? null : color };
}

// Checks the shape of the request. Whether the lines belong to the order, and whether the
// quantities fit them, is checked against the database when saving.
export function parseLineBatches(value: unknown): LineBatchChange[] | { error: string } {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) return { error: "Send the batches for each order line." };
  const seen = new Set<number>();
  const changes: LineBatchChange[] = [];
  for (const raw of value as unknown[]) {
    const line = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (typeof line.lineId !== "number" || !Number.isSafeInteger(line.lineId) || line.lineId < 1 || seen.has(line.lineId)) {
      return { error: "Send each order line once." };
    }
    seen.add(line.lineId);
    if (!Array.isArray(line.entries) || !Array.isArray(line.expected)) return { error: "Send the batches for each order line." };
    if (line.entries.length > BATCHES_PER_LINE || line.expected.length > BATCHES_PER_LINE) {
      return { error: `An order line can have at most ${BATCHES_PER_LINE} batches.` };
    }

    const entries: BatchEntry[] = [];
    for (const item of line.entries as unknown[]) {
      const entry = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const number = typeof entry.number === "string" ? normalizeBatchNumber(entry.number) : "";
      const problem = batchNumberProblem(number);
      if (problem) return { error: problem };
      if (entries.some((other) => other.number === number)) {
        return { error: `Batch ${number} is listed twice on one line. Combine the quantities.` };
      }
      if (typeof entry.quantity !== "number" || !Number.isSafeInteger(entry.quantity) || entry.quantity < 1) {
        return { error: `Enter a whole quantity for batch ${number}.` };
      }
      const color = parseColor(entry.color);
      if ("error" in color) return color;
      entries.push({ number, quantity: entry.quantity, color: color.color });
    }

    const expected: LineBatchChange["expected"] = [];
    for (const item of line.expected as unknown[]) {
      const entry = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      if (typeof entry.number !== "string" || typeof entry.quantity !== "number") {
        return { error: "Send the batches the line had before this change." };
      }
      expected.push({ number: entry.number, quantity: entry.quantity });
    }
    changes.push({ lineId: line.lineId, entries, expected });
  }
  return changes;
}

export function sameBatches(
  left: { number: string; quantity: number }[],
  right: { number: string; quantity: number }[],
): boolean {
  const key = (list: typeof left) => list.map((entry) => `${entry.number}:${entry.quantity}`).sort().join("|");
  return key(left) === key(right);
}

export function isMissingBatches(order: Pick<Order, "lines">): boolean {
  return order.lines.some((line) => line.batches.length === 0);
}

// Punctuation is ignored, so "B101" finds "B-101". One or two characters only find a batch
// with exactly that number.
export function batchNumberMatches(batchNumber: string, query: string): boolean {
  const wanted = query.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (wanted === "") return false;
  const number = batchNumber.replace(/[^A-Z0-9]/g, "");
  return wanted.length < 3 ? number === wanted : number.includes(wanted);
}

export type BatchUse = {
  order: Order;
  quantity: number;
  shipped: boolean;
  cancelled: boolean;
};

export type BatchSummary = {
  batch: Batch;
  uses: BatchUse[];
  // Cancelled orders stay in uses, but not in the dates or quantities.
  firstOrder: string | null;
  lastOrder: string | null;
  shippedQuantity: number;
  waitingQuantity: number;
};

export function summarizeBatches(batches: Batch[], orders: Order[]): BatchSummary[] {
  const uses = new Map<number, Map<number, BatchUse>>();
  for (const order of orders) {
    for (const entry of order.lines.flatMap((line) => line.batches)) {
      const byOrder = uses.get(entry.batch_id) ?? new Map<number, BatchUse>();
      const use = byOrder.get(order.id) ?? {
        order,
        quantity: 0,
        shipped: order.shipment !== null,
        cancelled: order.status === "cancelled",
      };
      use.quantity += entry.quantity;
      byOrder.set(order.id, use);
      uses.set(entry.batch_id, byOrder);
    }
  }
  return batches.map((batch) => {
    const list = [...(uses.get(batch.id)?.values() ?? [])];
    const active = list.filter((use) => !use.cancelled);
    const dates = active.map((use) => use.order.created_at).sort((a, b) => Date.parse(a) - Date.parse(b));
    const total = (shipped: boolean) =>
      active.filter((use) => use.shipped === shipped).reduce((sum, use) => sum + use.quantity, 0);
    return {
      batch,
      uses: list,
      firstOrder: dates[0] ?? null,
      lastOrder: dates.at(-1) ?? null,
      shippedQuantity: total(true),
      waitingQuantity: total(false),
    };
  });
}

export function colorLabel(color: string | null): string {
  return color ?? "Color not set";
}

export function describeBatches(batches: LineBatch[]): string {
  if (batches.length === 0) return "none";
  return batches.map((batch) => `${batch.batch_number} (${colorLabel(batch.lid_crimp_color)}) × ${batch.quantity}`).join(", ");
}
