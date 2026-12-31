// Server-only. Records and sends the emails that tell a customer an order changed.
import { appBaseUrl } from "./app-url";
import { sql, type Query } from "./db";
import { createUnsubscribeToken, statusEmailsOn } from "./email-preferences";
import { mailConfigured, sendMail, SENDER_NAME, type Mail, type MailResult } from "./mail";
import { orderStanding } from "./order-status";
import {
  renderStatusEmail,
  type EmailRecord,
  type OrderEmail,
  type EmailStatus,
  type SkipReason,
  type StatusChange,
  type StatusEvent,
} from "./status-email";
import type { Order } from "./types";

export type QueuedEmail = { id: number; mail: Mail };


// One address and nothing else: no spaces, commas or brackets that could add a recipient.
const SINGLE_ADDRESS = /^[^\s@,;:<>"()[\]\\]+@[^\s@,;:<>"()[\]\\]+\.[^\s@,;:<>"()[\]\\]+$/;

type Recipient = { address: string; subject: string; hasAccount: boolean };

// A password customer is emailed at their login address, which they chose and can manage.
// Only an order with no account behind it falls back to the email typed on the order.
async function findRecipient(query: Query, stage: string, orderId: number): Promise<Recipient | null> {
  const rows = await query<{ contact_email: string | null; viewer_sub: string | null; email: string | null }>(
    `select o.contact_email, a.viewer_sub, a.email
     from orders o
     left join customer_accounts a on a.viewer_sub = o.submitted_by and a.app_stage = o.app_stage
     where o.app_stage = $1 and o.id = $2`,
    [stage, orderId],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.viewer_sub && row.email) return { address: row.email, subject: row.viewer_sub, hasAccount: true };
  const typed = row.contact_email?.trim() ?? "";
  if (typed.length > 200 || !SINGLE_ADDRESS.test(typed)) return null;
  return { address: typed, subject: `email:${typed.toLowerCase()}`, hasAccount: false };
}

async function emailHistory(query: Query, orderId: number): Promise<EmailRecord[]> {
  const rows = await query<{ event: StatusEvent; status: EmailStatus; amount_cents: string | number | null; tracking_numbers: string[] }>(
    "select event, status, amount_cents, tracking_numbers from order_status_emails where order_id = $1 order by id",
    [orderId],
  );
  return rows.map((row) => ({
    event: row.event,
    status: row.status,
    amount_cents: row.amount_cents === null ? null : Number(row.amount_cents),
    tracking_numbers: row.tracking_numbers,
  }));
}

function content(order: Order, change: StatusChange, recipient: Recipient, token: string) {
  const base = appBaseUrl();
  const standing = orderStanding(order);
  const usesPayment = change.event === "paid" || change.event === "partly_paid";
  const usesShipment = change.event === "shipped" || change.event === "tracking_updated";
  return {
    event: change.event,
    orderId: order.id,
    placedAt: order.created_at,
    company: order.company,
    items: order.lines.map((line) => ({ quantity: line.quantity, name: line.product_name, sku: line.sku })),
    payment:
      usesPayment && order.payment
        ? {
            amountCents: order.payment.amount_cents,
            balanceCents: standing.owedCents,
            method: order.payment.method,
            paidOn: order.payment.paid_on,
          }
        : null,
    shipment:
      usesShipment && order.shipment
        ? { carrier: order.shipment.carrier, shippedOn: order.shipment.shipped_on, trackingNumbers: change.trackingNumbers }
        : null,
    orderUrl: recipient.hasAccount ? `${base}/account#order-${order.id}` : null,
    unsubscribeUrl: `${base}/unsubscribe#${token}`,
    oneClickUrl: `${base}/api/email/unsubscribe?token=${token}`,
  };
}

// Runs inside the transaction that saved the change, with the order locked, so the row is
// written once per change however often the request is sent. A failure here is logged and
// rolled back to the savepoint: the operator's change is saved either way.
export async function queueStatusEmail(
  query: Query,
  input: { stage: string; order: Order; quiet: boolean; decide: (history: EmailRecord[]) => StatusChange | null },
): Promise<QueuedEmail | null> {
  const { stage, order, quiet } = input;
  await query("savepoint status_email");
  try {
    const change = input.decide(await emailHistory(query, order.id));
    if (!change) {
      await query("release savepoint status_email");
      return null;
    }
    const recipient = await findRecipient(query, stage, order.id);
    let status: EmailStatus = "pending";
    let reason: SkipReason | null = null;
    if (quiet) [status, reason] = ["skipped", "operator"];
    else if (!recipient) [status, reason] = ["skipped", "no_recipient"];
    else if (stage !== "production") [status, reason] = ["skipped", "preview"];
    else if (!(await statusEmailsOn(stage, recipient.subject, query))) status = "opted_out";
    else if (!mailConfigured()) [status, reason] = ["skipped", "not_configured"];

    const rows = await query<{ id: string | number }>(
      `insert into order_status_emails (app_stage, order_id, event, recipient, status, reason, amount_cents, tracking_numbers)
       values ($1, $2, $3, $4, $5, $6, $7, $8::text[])
       returning id`,
      [stage, order.id, change.event, recipient?.address ?? null, status, reason, change.amountCents, change.trackingNumbers],
    );
    let queued: QueuedEmail | null = null;
    if (status === "pending" && recipient) {
      const token = await createUnsubscribeToken(query, stage, recipient.subject, recipient.address);
      const { oneClickUrl, ...details } = content(order, change, recipient, token);
      const rendered = renderStatusEmail(details);
      queued = {
        id: Number(rows[0].id),
        mail: {
          to: recipient.address,
          fromName: SENDER_NAME,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          headers: {
            "List-Unsubscribe": `<${oneClickUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        },
      };
    }
    await query("release savepoint status_email");
    return queued;
  } catch (error) {
    await query("rollback to savepoint status_email");
    console.error(`Could not record the status email for order ${order.id}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

// After the change is committed and the response sent. Never throws.
export async function deliverStatusEmail(email: QueuedEmail, send: (mail: Mail) => Promise<MailResult> = sendMail): Promise<MailResult> {
  let result: MailResult;
  try {
    result = await send(email.mail);
  } catch {
    result = "failed";
  }
  if (result === "failed") console.error(`Status email ${email.id} failed to send`);
  try {
    await sql(
      `update order_status_emails
       set status = $2, reason = $3, updated_at = now()
       where id = $1 and status = 'pending'`,
      [email.id, result, result === "skipped" ? "not_configured" : null],
    );
  } catch (error) {
    console.error(`Could not record the result of status email ${email.id}:`, error instanceof Error ? error.message : error);
  }
  return result;
}

export async function listOrderEmails(stage: string): Promise<Record<number, OrderEmail[]>> {
  type Row = Omit<OrderEmail, "id" | "order_id" | "created_at"> & {
    id: string | number;
    order_id: string | number;
    created_at: string | Date;
  };
  const rows = await sql<Row>(
    `select id, order_id, event, status, reason, recipient, created_at
     from order_status_emails
     where app_stage = $1
     order by id`,
    [stage],
  );
  const byOrder: Record<number, OrderEmail[]> = {};
  for (const row of rows) {
    const orderId = Number(row.order_id);
    (byOrder[orderId] ??= []).push({
      ...row,
      id: Number(row.id),
      order_id: orderId,
      created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    });
  }
  return byOrder;
}
