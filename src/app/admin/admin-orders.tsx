"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  carrierLabel,
  matchesFilter,
  matchesSearch,
  methodLabel,
  orderStanding,
  summarizeOrders,
  trackingUrl,
  type OrderFilter,
  type OrderStanding,
} from "@/lib/order-status";
import type { Order, OrderShipment } from "@/lib/types";
import { PaymentForm, ShippingForm } from "./order-forms";
import { formatDay, formatOrderDate, usd } from "./order-format";

const FILTERS: { id: OrderFilter; label: string; about: string }[] = [
  { id: "outstanding", label: "Outstanding", about: "Not fully paid, not shipped, or both." },
  { id: "unpaid", label: "Not paid", about: "Nothing received yet, or a balance is still owed." },
  { id: "paid", label: "Paid", about: "Paid in full, shipped or not." },
  { id: "to-ship", label: "To ship", about: "Not shipped yet, paid or not." },
  { id: "shipped", label: "Shipped", about: "Shipped, paid or not." },
  { id: "all", label: "All", about: "Every order, including cancelled ones." },
];

const button = "rounded-lg border border-line px-3 py-2 disabled:opacity-60";
const primaryButton = "rounded-lg bg-accent px-3 py-2 text-accent-ink disabled:opacity-60";

type Send = (path: string, method: "PUT" | "DELETE", body: unknown, done: string) => Promise<string | null>;

export function AdminOrders({ orders }: { orders: Order[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<OrderFilter>("outstanding");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number[]>([]);
  const [notice, setNotice] = useState<{ text: string; orderId: number } | null>(null);
  const [refreshing, startRefresh] = useTransition();

  const rows = useMemo(() => orders.map((order) => ({ order, standing: orderStanding(order) })), [orders]);
  const summary = useMemo(() => summarizeOrders(rows.map((row) => row.standing)), [rows]);
  const found = rows.filter((row) => matchesSearch(row.order, query));
  const visible = found.filter((row) => matchesFilter(row.standing, filter));
  const current = FILTERS.find((entry) => entry.id === filter)!;
  const searching = query.trim() !== "";
  const noticeHidden = notice !== null && !visible.some((row) => row.order.id === notice.orderId);

  function toggle(id: number) {
    setOpen((ids) => (ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]));
  }

  // Resolves to an error to show beside the control that was used, or null once saved.
  async function send(orderId: number, path: string, method: "PUT" | "DELETE", body: unknown, done: string) {
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/${path}`, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        if (payload.error === "forbidden") return "Your admin session ended. Reload the page and log in again.";
        return payload.error || "The change could not be saved.";
      }
    } catch {
      return "The change could not be saved. Check the connection and try again.";
    }
    startRefresh(() => {
      router.refresh();
      setNotice({ text: done, orderId });
    });
    return null;
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-4 sm:p-5">
      <h2 className="text-xl font-semibold">Orders</h2>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Outstanding" value={summary.counts.outstanding} note="to be paid or shipped" />
        <Tile
          label="Owed to you"
          value={usd(summary.owedCents)}
          note={summary.owedUnknown > 0 ? `plus ${summary.owedUnknown} with price not set` : "across unpaid orders"}
        />
        <Tile
          label="Not paid"
          value={summary.counts.unpaid}
          note={summary.partlyPaid > 0 ? `includes ${summary.partlyPaid} partly paid` : "orders"}
        />
        <Tile label="Paid" value={summary.counts.paid} note="orders, in full" />
        <Tile label="Paid, not shipped" value={summary.paidNotShipped} note="ready to send" />
        <Tile label="Shipped" value={summary.counts.shipped} note="orders" />
      </dl>

      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Filter orders">
        {FILTERS.map((entry) => (
          <button
            key={entry.id}
            className={`rounded-lg px-3 py-2 text-sm ${filter === entry.id ? "bg-accent text-accent-ink" : "border border-line"}`}
            type="button"
            aria-pressed={filter === entry.id}
            onClick={() => setFilter(entry.id)}
          >
            {entry.label} ({summary.counts[entry.id]})
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted">{current.about}</p>

      <label className="mt-4 grid max-w-md gap-1 text-sm">
        Search company, contact, order number or tracking number
        <input
          className="rounded-lg border border-line bg-paper px-3 py-2"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={200}
        />
      </label>

      <div className="sticky top-2 z-10 mt-4" role="status">
        {notice ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent bg-card px-3 py-2 text-sm shadow-sm">
            <p>{notice.text}</p>
            <div className="flex gap-3">
              {noticeHidden ? (
                <button
                  className="font-medium underline"
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setQuery(`#${notice.orderId}`);
                    setOpen((ids) => [...new Set([...ids, notice.orderId])]);
                  }}
                >
                  Show order {notice.orderId}
                </button>
              ) : null}
              <button className="underline" type="button" onClick={() => setNotice(null)}>
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="mt-4 rounded-xl border border-line p-4 text-muted">
          {orders.length === 0 ? (
            <p>No orders yet. An order appears here when a customer submits one.</p>
          ) : searching ? (
            <p>
              No match for “{query.trim()}” under {current.label}.{" "}
              {filter !== "all" && found.length > 0 ? (
                <button className="underline" type="button" onClick={() => setFilter("all")}>
                  Show {found.length} under All
                </button>
              ) : null}
            </p>
          ) : (
            <p>{filter === "outstanding" ? "Nothing outstanding. Every order is paid and shipped." : `No orders under ${current.label}.`}</p>
          )}
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {visible.map(({ order, standing }) => (
            <OrderRow
              key={order.id}
              order={order}
              standing={standing}
              open={open.includes(order.id)}
              refreshing={refreshing}
              onToggle={() => toggle(order.id)}
              send={(path, method, body, done) => send(order.id, path, method, body, done)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string | number; note: string }) {
  return (
    <div className="flex flex-col rounded-xl border border-line bg-paper/60 px-3 py-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
      <dd className="text-xs text-muted">{note}</dd>
    </div>
  );
}

const tones = {
  todo: "border-red-800/40 bg-red-50 text-red-900",
  part: "border-amber-700/40 bg-amber-50 text-amber-950",
  done: "border-accent/40 bg-accent/10 text-accent",
  off: "border-line bg-paper text-muted",
};

function Label({ tone, children }: { tone: keyof typeof tones; children: React.ReactNode }) {
  return <span className={`rounded-md border px-2 py-0.5 text-sm font-medium ${tones[tone]}`}>{children}</span>;
}

function StandingLabels({ order, standing }: { order: Order; standing: OrderStanding }) {
  if (standing.cancelled) return <Label tone="off">Cancelled</Label>;
  return (
    <>
      {standing.payment === "paid" ? (
        <Label tone="done">Paid</Label>
      ) : standing.payment === "partial" ? (
        <Label tone="part">Partly paid</Label>
      ) : (
        <Label tone="todo">Not paid</Label>
      )}
      {order.shipment ? (
        <Label tone="done">Shipped {formatDay(order.shipment.shipped_on)}</Label>
      ) : (
        <Label tone="todo">Not shipped</Label>
      )}
    </>
  );
}

function OrderRow({
  order,
  standing,
  open,
  refreshing,
  onToggle,
  send,
}: {
  order: Order;
  standing: OrderStanding;
  open: boolean;
  refreshing: boolean;
  onToggle: () => void;
  send: Send;
}) {
  const detailId = `order-${order.id}-details`;
  const owes = !standing.cancelled && standing.owedCents !== 0;
  return (
    <li className="rounded-xl border border-line">
      <button
        className="flex w-full items-start gap-3 rounded-xl p-4 text-left hover:bg-paper/60"
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
      >
        <span aria-hidden="true" className={`mt-0.5 text-muted transition-transform ${open ? "rotate-90" : ""}`}>
          ▸
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <span className="min-w-0">
            <span className="block font-medium [overflow-wrap:anywhere]">
              Order {order.id} · {order.company}
            </span>
            <span className="block text-sm text-muted">{formatOrderDate(order.created_at)}</span>
            <span className="mt-2 flex flex-wrap gap-2">
              <StandingLabels order={order} standing={standing} />
            </span>
          </span>
          <span className="tabular-nums sm:text-right">
            <span className="block font-medium">
              {standing.totalCents === null ? "Price not set" : `Total ${usd(standing.totalCents)}`}
            </span>
            {owes ? (
              <span className="block text-sm font-medium text-red-900">
                {standing.owedCents === null ? "Amount owed unknown" : `Owes ${usd(standing.owedCents)}`}
              </span>
            ) : null}
          </span>
        </span>
      </button>
      {order.shipment ? (
        <div className="px-4 pb-4 pl-11">
          <TrackingNumbers shipment={order.shipment} />
        </div>
      ) : null}
      <div id={detailId} hidden={!open}>
        {open ? <OrderDetails order={order} standing={standing} refreshing={refreshing} send={send} /> : null}
      </div>
    </li>
  );
}

function TrackingNumbers({ shipment }: { shipment: OrderShipment }) {
  if (shipment.tracking_numbers.length === 0) {
    return <p className="text-sm text-muted">No tracking number added yet.</p>;
  }
  return (
    <ul className="grid gap-2 text-sm">
      {shipment.tracking_numbers.map((number) => {
        const url = trackingUrl(shipment.carrier, number);
        return (
          <li key={number} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-muted">{shipment.carrier === "other" ? "Tracking" : carrierLabel(shipment.carrier)}</span>
            {url ? (
              <a className="underline [overflow-wrap:anywhere]" href={url} target="_blank" rel="noopener noreferrer">
                {number}
              </a>
            ) : (
              <span className="[overflow-wrap:anywhere]">{number}</span>
            )}
            <CopyButton value={number} />
          </li>
        );
      })}
    </ul>
  );
}

function CopyButton({ value }: { value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }
  return (
    <button className="rounded-lg border border-line px-2 py-1" type="button" aria-label={`Copy tracking number ${value}`} onClick={copy}>
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}</span>
    </button>
  );
}

function OrderDetails({
  order,
  standing,
  refreshing,
  send,
}: {
  order: Order;
  standing: OrderStanding;
  refreshing: boolean;
  send: Send;
}) {
  const [editing, setEditing] = useState<"payment" | "shipping" | null>(null);
  const { payment, shipment } = order;
  const name = `Order ${order.id}`;

  async function save(path: "payment" | "shipping", body: unknown, done: string) {
    const error = await send(path, "PUT", body, done);
    if (!error) setEditing(null);
    return error;
  }

  return (
    <div className="grid gap-4 border-t border-line p-4 text-sm lg:grid-cols-2">
      <div>
        <h3 className="font-semibold">Items</h3>
        <ul className="mt-2 divide-y divide-line/70">
          {order.lines.map((line) => (
            <li key={line.id} className="flex justify-between gap-4 py-1.5">
              <span>
                {line.quantity} × {line.product_name || "Untitled product"}
                {line.sku ? <span className="text-muted"> · {line.sku}</span> : null}
              </span>
              <span className="shrink-0 tabular-nums">
                {line.unit_price_cents === null ? "Price not set" : usd(line.unit_price_cents * line.quantity)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-4">
        <div>
          <h3 className="font-semibold">Contact</h3>
          <p className="mt-2 [overflow-wrap:anywhere]">
            {[order.contact_name, order.contact_email, order.contact_phone].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div>
          <h3 className="font-semibold">Order notes</h3>
          <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{order.notes || "None"}</p>
        </div>
      </div>

      <section className="rounded-xl border border-line p-4" aria-label={`${name} payment`}>
        <h3 className="font-semibold">Payment</h3>
        {payment ? (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 [overflow-wrap:anywhere]">
            <Detail label="Received" value={`${usd(payment.amount_cents)} by ${methodLabel(payment.method)}`} />
            <Detail label="Date paid" value={formatDay(payment.paid_on)} />
            {payment.reference ? <Detail label="Reference" value={payment.reference} /> : null}
            {payment.due_cents !== null && payment.due_cents !== standing.totalCents && standing.totalCents !== null ? (
              <Detail label="Amount due" value={`${usd(payment.due_cents)} after the crypto discount`} />
            ) : null}
            {standing.owedCents === null ? <Detail label="Still owed" value="Unknown, because a price is not set" /> : null}
            {standing.owedCents ? <Detail label="Still owed" value={usd(standing.owedCents)} /> : null}
            {standing.overpaidCents > 0 ? <Detail label="Overpaid by" value={usd(standing.overpaidCents)} /> : null}
          </dl>
        ) : (
          <p className="mt-2 text-muted">No payment recorded.</p>
        )}
        {standing.cancelled ? null : editing === "payment" ? (
          <PaymentForm
            order={order}
            busy={refreshing}
            onCancel={() => setEditing(null)}
            onSave={(body, paid) => save("payment", body, `${name} is ${paid ? "marked paid" : "partly paid"}.`)}
          />
        ) : (
          <div className="mt-3 flex flex-wrap items-start gap-2">
            <button className={payment ? button : primaryButton} type="button" disabled={refreshing} onClick={() => setEditing("payment")}>
              {payment ? "Edit payment" : "Mark paid"}
            </button>
            {payment ? (
              <ConfirmButton
                label="Undo payment"
                question="Remove this payment? The order goes back to not paid."
                confirmLabel="Remove payment"
                onConfirm={() => send("payment", "DELETE", undefined, `${name} is back to not paid.`)}
              />
            ) : null}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-line p-4" aria-label={`${name} shipping`}>
        <h3 className="font-semibold">Shipping</h3>
        {shipment ? (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <Detail label="Ship date" value={formatDay(shipment.shipped_on)} />
            <Detail label="Carrier" value={carrierLabel(shipment.carrier)} />
            <Detail label="Tracking" value={shipment.tracking_numbers.join(", ") || "Not added yet"} />
          </dl>
        ) : (
          <p className="mt-2 text-muted">Not shipped yet.</p>
        )}
        {standing.cancelled ? null : editing === "shipping" ? (
          <ShippingForm
            shipment={shipment}
            busy={refreshing}
            onCancel={() => setEditing(null)}
            onSave={(body) => save("shipping", body, shipment ? `${name} shipping is updated.` : `${name} is marked shipped.`)}
          />
        ) : (
          <div className="mt-3 flex flex-wrap items-start gap-2">
            <button className={shipment ? button : primaryButton} type="button" disabled={refreshing} onClick={() => setEditing("shipping")}>
              {!shipment ? "Mark shipped" : shipment.tracking_numbers.length === 0 ? "Add tracking" : "Edit shipping"}
            </button>
            {shipment ? (
              <ConfirmButton
                label="Undo shipped"
                question="Remove the ship date and tracking numbers? The order goes back to not shipped."
                confirmLabel="Remove shipment"
                onConfirm={() => send("shipping", "DELETE", undefined, `${name} is back to not shipped.`)}
              />
            ) : null}
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-start gap-2 lg:col-span-2">
        <Link className={button} href={`/admin/orders/${order.id}/invoice`}>
          Generate invoice
        </Link>
        <a className={button} href={`/api/admin/orders/${order.id}/fulfillment`}>
          Export PDF fulfillment form
        </a>
        {standing.cancelled ? (
          <ConfirmButton
            label="Restore order"
            question={null}
            confirmLabel="Restore order"
            onConfirm={() => send("status", "PUT", { status: "submitted" }, `${name} is restored.`)}
          />
        ) : (
          <ConfirmButton
            label="Cancel order"
            question={`Cancel order ${order.id} for ${order.company}? It leaves every list except All and counts toward no totals. The customer is not told, and you can restore it later.`}
            confirmLabel="Yes, cancel order"
            onConfirm={() => send("status", "PUT", { status: "cancelled" }, `${name} is cancelled.`)}
          />
        )}
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

// A null question runs the action on the first press.
function ConfirmButton({
  label,
  question,
  confirmLabel,
  onConfirm,
}: {
  label: string;
  question: string | null;
  confirmLabel: string;
  onConfirm: () => Promise<string | null>;
}) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    setError("");
    setPending(true);
    const problem = await onConfirm();
    setPending(false);
    if (problem) setError(problem);
    else setAsking(false);
  }

  const problem = error ? (
    <p className="mt-2 text-red-800" role="alert">
      {error}
    </p>
  ) : null;

  if (!asking) {
    return (
      <div>
        <button className={button} type="button" disabled={pending} onClick={() => (question === null ? run() : setAsking(true))}>
          {label}
        </button>
        {problem}
      </div>
    );
  }
  return (
    <div className="w-full rounded-lg border border-red-800/40 bg-red-50 p-3">
      <p>{question}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button className="rounded-lg bg-red-800 px-3 py-2 text-white disabled:opacity-60" type="button" disabled={pending} onClick={run}>
          {confirmLabel}
        </button>
        <button className={`${button} bg-card`} type="button" disabled={pending} autoFocus onClick={() => setAsking(false)}>
          Keep as is
        </button>
      </div>
      {problem}
    </div>
  );
}
