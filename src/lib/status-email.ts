// What the customer is emailed when an order changes, and the email itself. Reads no
// database, so tests and the admin desk can use it.
import { carrierLabel, methodLabel, orderStanding, trackingUrl } from "./order-status";
import type { CarrierId, Order, PaymentMethodId } from "./types";

export type StatusEvent = "paid" | "partly_paid" | "shipped" | "tracking_updated" | "cancelled" | "restored";
export type EmailStatus = "pending" | "sent" | "skipped" | "failed" | "opted_out";
export type SkipReason = "not_configured" | "operator" | "no_recipient" | "preview";

export const EVENT_LABELS: Record<StatusEvent, string> = {
  paid: "Paid in full",
  partly_paid: "Partly paid",
  shipped: "Shipped",
  tracking_updated: "Tracking updated",
  cancelled: "Cancelled",
  restored: "Restored",
};

// One row of an order's email history, as the admin desk shows it.
export type OrderEmail = {
  id: number;
  order_id: number;
  event: StatusEvent;
  status: EmailStatus;
  reason: SkipReason | null;
  recipient: string | null;
  created_at: string;
};

// One earlier email for the same order, oldest first.
export type EmailRecord = {
  event: StatusEvent;
  status: EmailStatus;
  amount_cents: number | null;
  tracking_numbers: string[];
};

export type StatusChange = { event: StatusEvent; amountCents: number | null; trackingNumbers: string[] };

// A pending email is on its way, so it counts as told: a quick undo and redo sends nothing new.
function told(record: EmailRecord): boolean {
  return record.status === "sent" || record.status === "pending";
}

function latest(history: EmailRecord[], events: StatusEvent[]): EmailRecord | undefined {
  return history.findLast((record) => events.includes(record.event));
}

// A new payment state is news. Edits within one state, and an undo, are not. Marking it paid
// again with the amount the customer was already told about sends nothing.
export function paymentChange(before: Order, after: Order, history: EmailRecord[]): StatusChange | null {
  if (!after.payment) return null;
  const was = orderStanding(before).payment;
  const now = orderStanding(after).payment;
  if (now === was || (now === "partial" && was !== "unpaid")) return null;
  const event = now === "paid" ? "paid" : "partly_paid";
  const amountCents = after.payment.amount_cents;
  const last = latest(history, ["paid", "partly_paid"]);
  if (last && told(last) && last.event === event && last.amount_cents === amountCents) return null;
  return { event, amountCents, trackingNumbers: [] };
}

// The first shipment is news. After the customer was told it shipped, only tracking numbers
// they have not been sent are. Until then, edits send nothing.
export function shipmentChange(before: Order, after: Order, history: EmailRecord[]): StatusChange | null {
  if (!after.shipment) return null;
  const announced = history.some((record) => record.event === "shipped" && told(record));
  if (!announced) {
    return before.shipment ? null : { event: "shipped", amountCents: null, trackingNumbers: after.shipment.tracking_numbers };
  }
  const known = new Set(
    history
      .filter((record) => (record.event === "shipped" || record.event === "tracking_updated") && told(record))
      .flatMap((record) => record.tracking_numbers.map((number) => number.toUpperCase())),
  );
  const added = after.shipment.tracking_numbers.filter((number) => !known.has(number.toUpperCase()));
  return added.length > 0 ? { event: "tracking_updated", amountCents: null, trackingNumbers: added } : null;
}

// A restore is only news to a customer who was told about the cancellation.
export function statusChange(before: string, after: string, history: EmailRecord[]): StatusChange | null {
  if (before === after) return null;
  if (after === "cancelled") return { event: "cancelled", amountCents: null, trackingNumbers: [] };
  const last = latest(history, ["cancelled", "restored"]);
  return last?.event === "cancelled" && told(last) ? { event: "restored", amountCents: null, trackingNumbers: [] } : null;
}

export type StatusEmailContent = {
  event: StatusEvent;
  orderId: number;
  placedAt: string;
  company: string;
  items: { quantity: number; name: string | null; sku: string | null }[];
  payment: { amountCents: number; balanceCents: number | null; method: PaymentMethodId; paidOn: string } | null;
  shipment: { carrier: CarrierId; shippedOn: string; trackingNumbers: string[] } | null;
  // Only for customers with an account, who can log in to see it.
  orderUrl: string | null;
  unsubscribeUrl: string;
};

const ITEM_LIMIT = 6;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function money(cents: number): string {
  return usd.format(cents / 100);
}

function placedDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" }).format(date);
}

// A calendar day has no time zone, so it is printed in UTC to stay the same day.
function calendarDay(value: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${value}T00:00:00Z`),
  );
}

// Customers and the operator typed these values. One line each, so none can pose as another.
function plain(value: string | null): string {
  return (value ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

type Tracking = { number: string; url: string | null };
type Block = { kind: "text"; value: string } | { kind: "tracking"; carrier: string; numbers: Tracking[] };

function subjectFor(content: StatusEmailContent): string {
  const order = `Order ${content.orderId}`;
  switch (content.event) {
    case "paid":
      return `${order} is paid in full`;
    case "partly_paid":
      return `${order}: partial payment received`;
    case "shipped":
      return `${order} has shipped`;
    case "tracking_updated":
      return `${order}: tracking updated`;
    case "cancelled":
      return `${order} has been cancelled`;
    case "restored":
      return `${order} has been restored`;
  }
}

function leadFor(content: StatusEmailContent): Block[] {
  const { payment, shipment, orderId } = content;
  const text = (value: string): Block => ({ kind: "text", value });
  const tracking = (): Block | null => {
    if (!shipment || shipment.trackingNumbers.length === 0) return null;
    return {
      kind: "tracking",
      carrier: shipment.carrier === "other" ? "Tracking" : carrierLabel(shipment.carrier),
      numbers: shipment.trackingNumbers.map((number) => ({ number, url: trackingUrl(shipment.carrier, number) })),
    };
  };
  const by = shipment && shipment.carrier !== "other" ? ` by ${carrierLabel(shipment.carrier)}` : "";
  switch (content.event) {
    case "paid":
      return payment
        ? [text(`We received your payment of ${money(payment.amountCents)} by ${methodLabel(payment.method)} on ${calendarDay(payment.paidOn)}. Order ${orderId} is paid in full. Thank you.`)]
        : [];
    case "partly_paid":
      return payment
        ? [
            text(`We received ${money(payment.amountCents)} by ${methodLabel(payment.method)} on ${calendarDay(payment.paidOn)} toward order ${orderId}.`),
            text(
              payment.balanceCents === null
                ? "The remaining balance is shown on your invoice."
                : `Balance due: ${money(payment.balanceCents)}.`,
            ),
          ]
        : [];
    case "shipped": {
      const list = tracking();
      return shipment
        ? [
            text(`Order ${orderId} shipped${by} on ${calendarDay(shipment.shippedOn)}.`),
            list ?? text("Tracking numbers will follow when available."),
          ]
        : [];
    }
    case "tracking_updated": {
      const list = tracking();
      return shipment && list
        ? [text(`New tracking for order ${orderId}, shipped${by} on ${calendarDay(shipment.shippedOn)}:`), list]
        : [];
    }
    case "cancelled":
      return [text(`Order ${orderId} has been cancelled. If you did not expect this, reply to this email or contact your Orbitrex representative.`)];
    case "restored":
      return [text(`Order ${orderId} has been restored and is active again. Nothing more is needed from you.`)];
  }
}

function itemLines(content: StatusEmailContent): string[] {
  const lines = content.items
    .slice(0, ITEM_LIMIT)
    .map((item) => `${item.quantity} × ${plain(item.name) || "Untitled product"}${plain(item.sku) ? ` (${plain(item.sku)})` : ""}`);
  const more = content.items.length - ITEM_LIMIT;
  if (more > 0) lines.push(`and ${more} more item${more === 1 ? "" : "s"}`);
  return lines;
}

export function renderStatusEmail(content: StatusEmailContent): { subject: string; text: string; html: string } {
  const subject = subjectFor(content);
  const blocks = leadFor(content);
  const items = itemLines(content);
  const company = plain(content.company);
  const placed = placedDay(content.placedAt);
  const orderLine = `Order ${content.orderId}${placed ? `, placed ${placed}` : ""}`;

  const text = [
    "Orbitrex Peptides Wholesale",
    "",
    ...blocks.flatMap((block) =>
      block.kind === "text"
        ? [block.value, ""]
        : [...block.numbers.map((entry) => `${block.carrier} ${entry.number}${entry.url ? `: ${entry.url}` : ""}`), ""],
    ),
    orderLine,
    company ? `Company: ${company}` : "",
    "Items:",
    ...items.map((line) => `  ${line}`),
    "",
    content.orderUrl ? `View the order in your account: ${content.orderUrl}` : "",
    "",
    "Orbitrex Peptides Wholesale",
    `To stop order status emails: ${content.unsubscribeUrl}`,
  ]
    .filter((line, index, all) => line !== "" || (index > 0 && all[index - 1] !== ""))
    .join("\n");

  const e = escapeHtml;
  const para = "margin:0 0 14px;font-size:15px;line-height:1.55;color:#1f2a24;";
  const muted = "color:#5d6b63;";
  const link = "color:#166b37;text-decoration:underline;";
  const leadHtml = blocks
    .map((block) =>
      block.kind === "text"
        ? `<p style="${para}">${e(block.value)}</p>`
        : `<ul style="margin:0 0 14px;padding:0;list-style:none;font-size:15px;line-height:1.55;">${block.numbers
            .map(
              (entry) =>
                `<li style="margin:0 0 6px;word-break:break-all;"><span style="${muted}">${e(block.carrier)}</span> ${
                  entry.url ? `<a href="${e(entry.url)}" style="${link}">${e(entry.number)}</a>` : e(entry.number)
                }</li>`,
            )
            .join("")}</ul>`,
    )
    .join("");
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f5f4;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f4;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #dfe5e1;border-radius:10px;">
<tr><td style="padding:20px 24px;border-bottom:1px solid #dfe5e1;font-size:13px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#166b37;">Orbitrex Peptides Wholesale</td></tr>
<tr><td style="padding:24px;">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#122c1d;">${e(subject)}</h1>
${leadHtml}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 0;border-top:1px solid #dfe5e1;">
<tr><td style="padding:14px 0 0;font-size:14px;line-height:1.55;color:#1f2a24;">
<p style="margin:0 0 4px;font-weight:bold;">${e(orderLine)}</p>
${company ? `<p style="margin:0 0 10px;${muted}">${e(company)}</p>` : ""}
<ul style="margin:0;padding:0 0 0 18px;">${items.map((line) => `<li style="margin:0 0 4px;">${e(line)}</li>`).join("")}</ul>
</td></tr>
</table>
${
  content.orderUrl
    ? `<p style="margin:20px 0 0;"><a href="${e(content.orderUrl)}" style="display:inline-block;padding:10px 18px;background:#1a8443;color:#ffffff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:bold;">View order ${content.orderId}</a></p>`
    : ""
}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #dfe5e1;font-size:12px;line-height:1.5;${muted}">
You are receiving this because of an order placed with Orbitrex Peptides Wholesale.
<a href="${e(content.unsubscribeUrl)}" style="${link}">Stop order status emails</a>.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { subject, text, html };
}
