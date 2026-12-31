// The admin's payment, shipping and cancel changes, each saved in one transaction with the
// customer email it causes. The caller sends the returned email once the change is committed.
import { transaction, type Query } from "./db";
import { syncShippedMovements } from "./inventory";
import { queueStatusEmail, type QueuedEmail } from "./order-emails";
import { clearOrderRecord, lockOrder, savePayment, saveShipment, setOrderStatus } from "./orders";
import { paymentChange, shipmentChange, statusChange, type EmailRecord } from "./status-email";
import type { Order, OrderPayment, OrderShipment } from "./types";

export type Saved = { email: QueuedEmail | null } | null;

// Thrown to roll back what `alsoSave` wrote when the shipment itself cannot be saved.
export class OrderGone extends Error {}

// Null when the order is missing or was cancelled in the meantime.
export async function changePayment(stage: string, order: Order, payment: OrderPayment, quiet: boolean): Promise<Saved> {
  return transaction(async (query) => {
    const before = await lockOrder(query, stage, order.id);
    if (!before || !(await savePayment(stage, order.id, payment, query))) return null;
    const lines = { lines: order.lines };
    const updated = { ...before, ...lines, payment };
    const decide = (history: EmailRecord[]) => paymentChange({ ...before, ...lines }, updated, history);
    return { email: await queueStatusEmail(query, { stage, order: updated, quiet, decide }) };
  });
}

// `alsoSave` runs in the same transaction first, for batches saved with the shipment. Throws
// OrderGone when the order is missing or was cancelled in the meantime. The inventory
// ledger's shipped rows are written in the same transaction, recorded as `by`.
export async function changeShipment(
  stage: string,
  order: Order,
  shipment: OrderShipment,
  quiet: boolean,
  alsoSave?: (query: Query) => Promise<void>,
  by = "admin",
): Promise<{ email: QueuedEmail | null }> {
  return transaction(async (query) => {
    const before = await lockOrder(query, stage, order.id);
    if (alsoSave) await alsoSave(query);
    if (!before || !(await saveShipment(stage, order.id, shipment, query))) throw new OrderGone();
    await syncShippedMovements(query, stage, order.id, by);
    // Batch numbers are an operator record and never part of the email.
    const lines = { lines: order.lines };
    const updated = { ...before, ...lines, shipment };
    const decide = (history: EmailRecord[]) => shipmentChange({ ...before, ...lines }, updated, history);
    return { email: await queueStatusEmail(query, { stage, order: updated, quiet, decide }) };
  });
}

// Undo shipped: removes the shipment and reverses its ledger rows together.
export async function clearShipment(stage: string, orderId: number, by: string): Promise<void> {
  await transaction(async (query) => {
    await lockOrder(query, stage, orderId);
    await clearOrderRecord(stage, orderId, "order_shipments", query);
    await syncShippedMovements(query, stage, orderId, by);
  });
}

export async function changeStatus(
  stage: string,
  order: Order,
  status: "submitted" | "cancelled",
  quiet: boolean,
  by = "admin",
): Promise<Saved> {
  return transaction(async (query) => {
    const before = await lockOrder(query, stage, order.id);
    if (!before || !(await setOrderStatus(stage, order.id, status, query))) return null;
    await syncShippedMovements(query, stage, order.id, by);
    const updated = { ...before, lines: order.lines, status };
    const decide = (history: EmailRecord[]) => statusChange(before.status, status, history);
    return { email: await queueStatusEmail(query, { stage, order: updated, quiet, decide }) };
  });
}
