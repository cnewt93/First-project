import type { ShipTo } from "./address-format";
import { batchesByLine } from "./batches";
import { sql, type Query } from "./db";
import type { CarrierId, LineBatch, Order, OrderLine, OrderPayment, OrderShipment, PaymentMethodId } from "./types";

export type { Order, OrderLine };
export { orderTotalCents } from "./order-status";

type OrderRow = {
  id: string | number;
  company: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  notes: string | null;
  status: string;
  created_at: string | Date;
  payment_method: PaymentMethodId | null;
  paid_on: string;
  amount_cents: string | number;
  due_cents: string | number | null;
  reference: string | null;
  carrier: CarrierId | null;
  shipped_on: string;
  tracking_numbers: string[];
} & { [K in keyof ShipTo as `ship_${K}`]: ShipTo[K] | null };

// Dates are read as text: as Date objects they would shift with the server's time zone.
const ORDER_SELECT = `
  select o.id, o.company, o.contact_name, o.contact_email, o.contact_phone, o.notes, o.status, o.created_at,
    p.method as payment_method, to_char(p.paid_on, 'YYYY-MM-DD') as paid_on, p.amount_cents, p.due_cents, p.reference,
    s.carrier, to_char(s.shipped_on, 'YYYY-MM-DD') as shipped_on, s.tracking_numbers,
    t.label as ship_label, t.recipient as ship_recipient, t.company as ship_company, t.line1 as ship_line1,
    t.line2 as ship_line2, t.city as ship_city, t.region as ship_region, t.postal_code as ship_postal_code,
    t.country as ship_country, t.phone as ship_phone, t.delivery_notes as ship_delivery_notes
  from orders o
  left join order_payments p on p.order_id = o.id
  left join order_shipments s on s.order_id = o.id
  left join order_ship_to t on t.order_id = o.id`;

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

function mapLine(line: LineRow, batches: Map<number, LineBatch[]>): OrderLine {
  return {
    id: Number(line.id),
    product_id: asId(line.product_id),
    product_name: line.product_name,
    sku: line.sku,
    unit: line.unit,
    quantity: Number(line.quantity),
    unit_price_cents: asCents(line.unit_price_cents),
    batches: batches.get(Number(line.id)) ?? [],
  };
}

function mapOrder(order: OrderRow, lines: OrderLine[]): Order {
  return {
    id: Number(order.id),
    company: order.company,
    contact_name: order.contact_name,
    contact_email: order.contact_email,
    contact_phone: order.contact_phone,
    notes: order.notes,
    status: order.status,
    created_at: asTime(order.created_at),
    lines,
    payment: order.payment_method
      ? {
          method: order.payment_method,
          paid_on: order.paid_on,
          amount_cents: Number(order.amount_cents),
          due_cents: asCents(order.due_cents),
          reference: order.reference,
        }
      : null,
    shipment: order.carrier
      ? { carrier: order.carrier, shipped_on: order.shipped_on, tracking_numbers: order.tracking_numbers }
      : null,
    ship_to: order.ship_recipient
      ? {
          label: order.ship_label,
          recipient: order.ship_recipient,
          company: order.ship_company,
          line1: order.ship_line1 ?? "",
          line2: order.ship_line2,
          city: order.ship_city ?? "",
          region: order.ship_region,
          postal_code: order.ship_postal_code,
          country: order.ship_country ?? "",
          phone: order.ship_phone,
          delivery_notes: order.ship_delivery_notes,
        }
      : null,
  };
}

function groupLines(lines: LineRow[], batches: Map<number, LineBatch[]>): Map<number, OrderLine[]> {
  const linesByOrder = new Map<number, OrderLine[]>();
  for (const line of lines) {
    const orderId = Number(line.order_id);
    const list = linesByOrder.get(orderId) ?? [];
    list.push(mapLine(line, batches));
    linesByOrder.set(orderId, list);
  }
  return linesByOrder;
}

// Every order, not a recent page: the desk's counts and dollars owed must include old
// orders that are still outstanding.
export async function listOrders(stage: string): Promise<Order[]> {
  const orders = await sql<OrderRow>(
    `${ORDER_SELECT}
     where o.app_stage = $1
     order by o.created_at desc, o.id desc`,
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
  const linesByOrder = groupLines(lines, await batchesByLine(stage));
  return orders.map((order) => mapOrder(order, linesByOrder.get(Number(order.id)) ?? []));
}

// One customer's newest orders, for their order history.
export async function listOrdersSubmittedBy(stage: string, viewerSub: string, limit: number): Promise<Order[]> {
  const orders = await sql<OrderRow>(
    `${ORDER_SELECT}
     where o.app_stage = $1 and o.submitted_by = $2
     order by o.created_at desc, o.id desc
     limit $3`,
    [stage, viewerSub, limit],
  );
  if (orders.length === 0) return [];
  const lines = await sql<LineRow>(
    `select id, order_id, product_id, product_name, sku, unit, quantity, unit_price_cents
     from order_lines
     where order_id = any($1::bigint[])
     order by id asc`,
    [orders.map((order) => Number(order.id))],
  );
  // Batch numbers are an operator record and are not shown in the customer's history.
  const linesByOrder = groupLines(lines, new Map());
  return orders.map((order) => mapOrder(order, linesByOrder.get(Number(order.id)) ?? []));
}

export async function getOrder(stage: string, id: number): Promise<Order | null> {
  const orders = await sql<OrderRow>(`${ORDER_SELECT} where o.app_stage = $1 and o.id = $2`, [stage, id]);
  const order = orders[0];
  if (!order) return null;
  const lines = await sql<LineRow>(
    `select id, order_id, product_id, product_name, sku, unit, quantity, unit_price_cents
     from order_lines
     where order_id = $1
     order by id asc`,
    [id],
  );
  const batches = await batchesByLine(stage, id);
  return mapOrder(order, lines.map((line) => mapLine(line, batches)));
}

// The order's status, payment and shipment, locked until the transaction ends so a doubled
// request waits and then sees this one's change. Lines are left empty: they never change here.
export async function lockOrder(query: Query, stage: string, id: number): Promise<Order | null> {
  const rows = await query<OrderRow>(`${ORDER_SELECT} where o.app_stage = $1 and o.id = $2 for update of o`, [stage, id]);
  return rows[0] ? mapOrder(rows[0], []) : null;
}

// Each write below is one statement that checks the stage itself, and returns false when
// the order is missing or was cancelled in the meantime.
export async function savePayment(
  stage: string,
  id: number,
  payment: OrderPayment,
  query: Query = sql,
): Promise<boolean> {
  const rows = await query(
    `insert into order_payments (order_id, method, paid_on, amount_cents, due_cents, reference)
     select o.id, $3::text, $4::date, $5::bigint, $6::bigint, $7::text
     from orders o
     where o.app_stage = $1 and o.id = $2 and o.status <> 'cancelled'
     on conflict (order_id) do update set
       method = excluded.method,
       paid_on = excluded.paid_on,
       amount_cents = excluded.amount_cents,
       due_cents = excluded.due_cents,
       reference = excluded.reference,
       updated_at = now()
     returning order_id`,
    [stage, id, payment.method, payment.paid_on, payment.amount_cents, payment.due_cents, payment.reference],
  );
  return rows.length > 0;
}

export async function saveShipment(
  stage: string,
  id: number,
  shipment: OrderShipment,
  query: Query = sql,
): Promise<boolean> {
  const rows = await query(
    `insert into order_shipments (order_id, carrier, shipped_on, tracking_numbers)
     select o.id, $3::text, $4::date, $5::text[]
     from orders o
     where o.app_stage = $1 and o.id = $2 and o.status <> 'cancelled'
     on conflict (order_id) do update set
       carrier = excluded.carrier,
       shipped_on = excluded.shipped_on,
       tracking_numbers = excluded.tracking_numbers,
       updated_at = now()
     returning order_id`,
    [stage, id, shipment.carrier, shipment.shipped_on, shipment.tracking_numbers],
  );
  return rows.length > 0;
}

export async function clearOrderRecord(
  stage: string,
  id: number,
  table: "order_payments" | "order_shipments",
  query: Query = sql,
): Promise<void> {
  await query(
    `delete from ${table} r
     using orders o
     where o.id = r.order_id and o.app_stage = $1 and o.id = $2 and o.status <> 'cancelled'`,
    [stage, id],
  );
}

export async function setOrderStatus(
  stage: string,
  id: number,
  status: "submitted" | "cancelled",
  query: Query = sql,
): Promise<boolean> {
  const rows = await query(`update orders set status = $3 where app_stage = $1 and id = $2 returning id`, [
    stage,
    id,
    status,
  ]);
  return rows.length > 0;
}
