import { sql } from "./db";
import type { Order, OrderLine } from "./types";

export type { Order, OrderLine };

type OrderRow = {
  id: string | number;
  company: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  notes: string | null;
  status: string;
  created_at: string | Date;
};

type LineRow = {
  id: string | number;
  order_id: string | number;
  product_id: string | number | null;
  product_name: string | null;
  sku: string | null;
  unit: string | null;
  quantity: string | number;
  unit_price_cents: string | number | null;
};

function asId(value: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  return Number(value);
}

function asTime(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function asCents(value: string | number | null): number | null {
  if (value === null || value === undefined || value === "") return null;
  return Number(value);
}

export async function listOrders(stage: string): Promise<Order[]> {
  const orders = await sql<OrderRow>(
    `select id, company, contact_name, contact_email, contact_phone, notes, status, created_at
     from orders
     where app_stage = $1
     order by created_at desc, id desc
     limit 200`,
    [stage],
  );
  if (orders.length === 0) return [];
  const lines = await sql<LineRow>(
    `select l.id, l.order_id, l.product_id, l.product_name, l.sku, l.unit, l.quantity, l.unit_price_cents
     from order_lines l
     join orders o on o.id = l.order_id
     where o.app_stage = $1
     order by l.id asc`,
    [stage],
  );
  const linesByOrder = new Map<number, OrderLine[]>();
  for (const line of lines) {
    const orderId = Number(line.order_id);
    const list = linesByOrder.get(orderId) ?? [];
    list.push({
      id: Number(line.id),
      product_id: asId(line.product_id),
      product_name: line.product_name,
      sku: line.sku,
      unit: line.unit,
      quantity: Number(line.quantity),
      unit_price_cents: asCents(line.unit_price_cents),
    });
    linesByOrder.set(orderId, list);
  }
  return orders.map((order) => ({
    id: Number(order.id),
    company: order.company,
    contact_name: order.contact_name,
    contact_email: order.contact_email,
    contact_phone: order.contact_phone,
    notes: order.notes,
    status: order.status,
    created_at: asTime(order.created_at),
    lines: linesByOrder.get(Number(order.id)) ?? [],
  }));
}

export async function getOrder(stage: string, id: number): Promise<Order | null> {
  const orders = await sql<OrderRow>(
    `select id, company, contact_name, contact_email, contact_phone, notes, status, created_at
     from orders
     where app_stage = $1 and id = $2`,
    [stage, id],
  );
  const order = orders[0];
  if (!order) return null;
  const lines = await sql<LineRow>(
    `select id, order_id, product_id, product_name, sku, unit, quantity, unit_price_cents
     from order_lines
     where order_id = $1
     order by id asc`,
    [id],
  );
  return {
    id: Number(order.id),
    company: order.company,
    contact_name: order.contact_name,
    contact_email: order.contact_email,
    contact_phone: order.contact_phone,
    notes: order.notes,
    status: order.status,
    created_at: asTime(order.created_at),
    lines: lines.map((line) => ({
      id: Number(line.id),
      product_id: asId(line.product_id),
      product_name: line.product_name,
      sku: line.sku,
      unit: line.unit,
      quantity: Number(line.quantity),
      unit_price_cents: asCents(line.unit_price_cents),
    })),
  };
}

export function orderTotalCents(order: Order): number | null {
  if (order.lines.length === 0) return null;
  if (order.lines.some((line) => line.unit_price_cents === null)) return null;
  return order.lines.reduce((sum, line) => sum + (line.unit_price_cents ?? 0) * line.quantity, 0);
}
