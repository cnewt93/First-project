// Payment and shipping rules for the Orders desk. Safe to import in client components: it
// reads no database.
import { batchNumberMatches, isMissingBatches } from "./batch-rules";
import { cryptoAmounts } from "./payment-methods";
import type { CarrierId, Order, OrderPayment, OrderShipment, PaymentMethodId } from "./types";

export const PAYMENT_METHODS: { id: PaymentMethodId; label: string; crypto: boolean }[] = [
  { id: "wire", label: "Wire", crypto: false },
  { id: "usdc", label: "USDC", crypto: true },
  { id: "usdt", label: "USDT", crypto: true },
  { id: "btc", label: "BTC", crypto: true },
  { id: "other", label: "Other", crypto: false },
];

// The tracking number is appended URL-encoded. "Other" has no link.
export const CARRIERS: { id: CarrierId; label: string; trackingUrl: string | null }[] = [
  { id: "usps", label: "USPS", trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=" },
  { id: "ups", label: "UPS", trackingUrl: "https://www.ups.com/track?tracknum=" },
  { id: "fedex", label: "FedEx", trackingUrl: "https://www.fedex.com/fedextrack/?trknbr=" },
  { id: "dhl", label: "DHL", trackingUrl: "https://www.dhl.com/us-en/home/tracking.html?tracking-id=" },
  { id: "other", label: "Other", trackingUrl: null },
];

export const REFERENCE_MAX = 200;
export const TRACKING_MAX_COUNT = 20;
export const TRACKING_MAX_LENGTH = 60;
// $100 million, far above any order here. Larger is a typing mistake.
const AMOUNT_MAX_CENTS = 10_000_000_000;
const EARLIEST_DATE = "2020-01-01";

export function methodLabel(id: PaymentMethodId): string {
  return PAYMENT_METHODS.find((method) => method.id === id)?.label ?? id;
}

export function carrierLabel(id: CarrierId): string {
  return CARRIERS.find((carrier) => carrier.id === id)?.label ?? id;
}

export function trackingUrl(id: CarrierId, trackingNumber: string): string | null {
  const base = CARRIERS.find((carrier) => carrier.id === id)?.trackingUrl;
  return base ? `${base}${encodeURIComponent(trackingNumber)}` : null;
}

export function orderTotalCents(order: Pick<Order, "lines">): number | null {
  if (order.lines.length === 0) return null;
  if (order.lines.some((line) => line.unit_price_cents === null)) return null;
  return order.lines.reduce((sum, line) => sum + (line.unit_price_cents ?? 0) * line.quantity, 0);
}

// What settles the order when it is paid this way: the invoice's crypto total for a crypto
// payment, otherwise the full total.
export function dueCents(totalCents: number, method: PaymentMethodId): number {
  const crypto = PAYMENT_METHODS.some((entry) => entry.id === method && entry.crypto);
  return crypto ? cryptoAmounts(totalCents).cryptoTotalCents : totalCents;
}

export type PaymentState = "unpaid" | "partial" | "paid";

export type OrderStanding = {
  cancelled: boolean;
  totalCents: number | null;
  payment: PaymentState;
  shipped: boolean;
  // Still to be collected. Null when a line has no price, so the amount is unknown.
  owedCents: number | null;
  overpaidCents: number;
  // Shipped, with at least one line that has no batch number recorded.
  batchMissing: boolean;
};

export function orderStanding(order: Order): OrderStanding {
  const totalCents = orderTotalCents(order);
  const cancelled = order.status === "cancelled";
  const shipped = order.shipment !== null;
  const batchMissing = shipped && !cancelled && isMissingBatches(order);
  const payment = order.payment;
  if (!payment) {
    return { cancelled, totalCents, payment: "unpaid", shipped, owedCents: totalCents, overpaidCents: 0, batchMissing };
  }
  const due = payment.due_cents ?? (totalCents === null ? null : dueCents(totalCents, payment.method));
  if (due === null) {
    return { cancelled, totalCents, payment: "partial", shipped, owedCents: null, overpaidCents: 0, batchMissing };
  }
  const owedCents = Math.max(0, due - payment.amount_cents);
  return {
    cancelled,
    totalCents,
    payment: owedCents === 0 ? "paid" : "partial",
    shipped,
    owedCents,
    overpaidCents: Math.max(0, payment.amount_cents - due),
    batchMissing,
  };
}

export type OrderFilter = "outstanding" | "unpaid" | "paid" | "to-ship" | "shipped" | "batch-missing" | "all";

export function matchesFilter(standing: OrderStanding, filter: OrderFilter): boolean {
  if (filter === "all") return true;
  if (standing.cancelled) return false;
  const paid = standing.payment === "paid";
  switch (filter) {
    case "outstanding":
      return !paid || !standing.shipped;
    case "unpaid":
      return !paid;
    case "paid":
      return paid;
    case "to-ship":
      return !standing.shipped;
    case "shipped":
      return standing.shipped;
    case "batch-missing":
      return standing.batchMissing;
  }
}

export type OrderSummary = {
  counts: Record<OrderFilter, number>;
  owedCents: number;
  partlyPaid: number;
  paidNotShipped: number;
  // Orders not fully paid whose balance is unknown, so owedCents leaves them out.
  owedUnknown: number;
};

export function summarizeOrders(standings: OrderStanding[]): OrderSummary {
  const summary: OrderSummary = {
    counts: { outstanding: 0, unpaid: 0, paid: 0, "to-ship": 0, shipped: 0, "batch-missing": 0, all: 0 },
    owedCents: 0,
    partlyPaid: 0,
    paidNotShipped: 0,
    owedUnknown: 0,
  };
  for (const standing of standings) {
    for (const filter of Object.keys(summary.counts) as OrderFilter[]) {
      if (matchesFilter(standing, filter)) summary.counts[filter] += 1;
    }
    if (standing.cancelled) continue;
    if (standing.payment === "partial") summary.partlyPaid += 1;
    if (standing.payment === "paid" && !standing.shipped) summary.paidNotShipped += 1;
    if (standing.owedCents === null) summary.owedUnknown += 1;
    else summary.owedCents += standing.owedCents;
  }
  return summary;
}

function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function matchesSearch(order: Order, query: string): boolean {
  const text = query.trim().toLowerCase();
  if (text === "") return true;
  const orderNumber = /^(?:order\s*)?#?\s*(\d+)$/.exec(text);
  if (orderNumber && Number(orderNumber[1]) === order.id) return true;
  const words = [order.company, order.contact_name, order.contact_email];
  if (words.some((value) => value?.toLowerCase().includes(text))) return true;
  if (order.lines.some((line) => line.batches.some((batch) => batchNumberMatches(batch.batch_number, text)))) return true;
  // Tracking and phone numbers are typed with and without spaces. A few digits would match
  // nearly every one of them, so "12" finds order 12 only.
  const code = compact(text);
  if (code.length < 4) return false;
  return [...(order.shipment?.tracking_numbers ?? []), order.contact_phone ?? ""].some((number) =>
    compact(number).includes(code),
  );
}

export function chicagoDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "America/Chicago",
  }).formatToParts(value);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function dateProblem(value: unknown, label: string, today: string): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `Choose the ${label}.`;
  const parsed = new Date(`${value}T00:00:00Z`);
  // Date rolls February 30 over to March, so compare it with what was sent.
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return `The ${label} is not a real date.`;
  }
  if (value < EARLIEST_DATE) return `The ${label} is too far in the past.`;
  if (value > today) return `The ${label} cannot be in the future.`;
  return null;
}

// Refuses text that is too long instead of cutting it: a shortened transaction hash or
// tracking number looks right and is wrong.
export function parsePayment(
  body: Record<string, unknown>,
  totalCents: number | null,
  today: string,
): OrderPayment | { error: string } {
  const method = PAYMENT_METHODS.find((entry) => entry.id === body.method)?.id;
  if (!method) return { error: "Choose how the order was paid." };

  const problem = dateProblem(body.paidOn, "date paid", today);
  if (problem) return { error: problem };

  const amount = body.amountCents;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) {
    return { error: "Enter the amount received, such as 1250.00." };
  }
  if (amount > AMOUNT_MAX_CENTS) return { error: "The amount received is too large." };

  // Without a price on every line the site cannot tell whether this settles the order, so
  // only the owner's own answer marks it paid.
  const due = totalCents === null ? (body.paidInFull === true ? amount : null) : dueCents(totalCents, method);
  if (amount === 0 && totalCents !== 0) return { error: "Enter an amount above zero." };

  if (body.reference !== undefined && body.reference !== null && typeof body.reference !== "string") {
    return { error: "The reference must be text." };
  }
  const reference = (body.reference ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (reference.length > REFERENCE_MAX) {
    return { error: `The reference can have at most ${REFERENCE_MAX} characters.` };
  }

  return {
    method,
    paid_on: body.paidOn as string,
    amount_cents: amount,
    due_cents: due,
    reference: reference === "" ? null : reference,
  };
}

export function parseShipment(body: Record<string, unknown>, today: string): OrderShipment | { error: string } {
  const carrier = CARRIERS.find((entry) => entry.id === body.carrier)?.id;
  if (!carrier) return { error: "Choose the carrier." };

  const problem = dateProblem(body.shippedOn, "ship date", today);
  if (problem) return { error: problem };

  if (!Array.isArray(body.trackingNumbers)) return { error: "Send the tracking numbers as a list." };
  if (body.trackingNumbers.length > TRACKING_MAX_COUNT) {
    return { error: `An order can have at most ${TRACKING_MAX_COUNT} tracking numbers.` };
  }
  const numbers = new Map<string, string>();
  for (const raw of body.trackingNumbers) {
    if (typeof raw !== "string") return { error: "Each tracking number must be text." };
    // Carriers print these in groups, but their tracking pages expect no spaces.
    const number = raw.trim().replace(/\s+/g, carrier === "other" ? " " : "");
    if (number === "") continue;
    if (number.length > TRACKING_MAX_LENGTH) {
      return { error: `A tracking number can have at most ${TRACKING_MAX_LENGTH} characters.` };
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(number)) {
      return { error: "Tracking numbers can use letters, digits, spaces and dashes. Enter the number, not a link." };
    }
    if (!numbers.has(number.toUpperCase())) numbers.set(number.toUpperCase(), number);
  }

  return { carrier, shipped_on: body.shippedOn as string, tracking_numbers: [...numbers.values()] };
}
