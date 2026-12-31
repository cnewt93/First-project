"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { batchNumberMatches, colorLabel } from "@/lib/batch-rules";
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
import { AddressLines } from "../address-form";
import { EVENT_LABELS, type OrderEmail } from "@/lib/status-email";
import type { Batch, Order, OrderLine, OrderShipment } from "@/lib/types";
import { AdminBatches } from "./admin-batches";
import { BatchesForm } from "./batch-fields";
import { BatchHistory } from "./batch-history";
import { PaymentForm, QuietBox, ShippingForm } from "./order-forms";
import { formatDay, formatOrderDate, usd } from "./order-format";

const FILTERS: { id: OrderFilter; label: string; about: string }[] = [
  { id: "outstanding", label: "Outstanding", about: "Not fully paid, not shipped, or both." },
  { id: "unpaid", label: "Not paid", about: "Nothing received yet, or a balance is still owed." },
  { id: "paid", label: "Paid", about: "Paid in full, shipped or not." },
  { id: "to-ship", label: "To ship", about: "Not shipped yet, paid or not." },
  { id: "shipped", label: "Shipped", about: "Shipped, paid or not." },
  { id: "batch-missing", label: "Batch missing", about: "Shipped, with at least one item that has no batch number." },
  { id: "all", label: "All", about: "Every order, including cancelled ones." },
];

const button = "btn btn-quiet btn-sm";
const primaryButton = "btn btn-sm";

type Send = (path: string, method: "PUT" | "DELETE", body: unknown, done: string) => Promise<string | null>;

export function AdminOrders({
  orders,
  emails,
  batches,
  initialFilter = "outstanding",
  initialQuery = "",
}: {
  orders: Order[];
  emails: Record<number, OrderEmail[]>;
  batches: Batch[];
  initialFilter?: OrderFilter;
  initialQuery?: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<"orders" | "batches">("orders");
  const [batchQuery, setBatchQuery] = useState("");
  const [filter, setFilter] = useState<OrderFilter>(initialFilter);
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState<number[]>([]);
  const [notice, setNotice] = useState<{ text: string; orderId: number | null } | null>(null);
  const [refreshing, startRefresh] = useTransition();

  const rows = useMemo(() => orders.map((order) => ({ order, standing: orderStanding(order) })), [orders]);
  const summary = useMemo(() => summarizeOrders(rows.map((row) => row.standing)), [rows]);
  const found = rows.filter((row) => matchesSearch(row.order, query));
  const visible = found.filter((row) => matchesFilter(row.standing, filter));
  const current = FILTERS.find((entry) => entry.id === filter)!;
  const searching = query.trim() !== "";
  const batchFound = searching && batches.some((batch) => batchNumberMatches(batch.batch_number, query));
  const noticeHidden = notice !== null && notice.orderId !== null && !visible.some((row) => row.order.id === notice.orderId);

  function toggle(id: number) {
    setOpen((ids) => (ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]));
  }

  function switchView(next: "orders" | "batches") {
    setView(next);
    setNotice(null);
  }

  function showOrder(id: number) {
    switchView("orders");
    setFilter("all");
    setQuery(`#${id}`);
    setOpen((ids) => [...new Set([...ids, id])]);
  }

  // Resolves to an error to show beside the control that was used, or null once saved.
  async function send(
    orderId: number | null,
    url: string,
    method: "PUT" | "PATCH" | "DELETE",
    body: unknown,
    done: string,
  ) {
    setNotice(null);
    try {
      const response = await fetch(url, {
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

  const noticeBox = (
    <div className="sticky top-[calc(var(--header-height)+0.75rem)] z-10 mt-5" role="status">
      {notice ? (
        <div className="notice notice-success flex flex-wrap items-center justify-between gap-x-4 gap-y-2 shadow-lift">
          <p>{notice.text}</p>
          <div className="flex gap-3">
            {noticeHidden ? (
              <button
                className="text-link"
                type="button"
                onClick={() => showOrder(notice.orderId!)}
              >
                Show order {notice.orderId}
              </button>
            ) : null}
            <button className="text-link" type="button" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );

  return (
    <section className="desk-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="card-title">{view === "orders" ? "Orders" : "Batch records"}</h2>
        <button className={button} type="button" onClick={() => switchView(view === "orders" ? "batches" : "orders")}>
          {view === "orders" ? `Batch records (${batches.length})` : "Back to orders"}
        </button>
      </div>

      {view === "batches" ? (
        <>
          {noticeBox}
          <AdminBatches
            batches={batches}
            orders={orders}
            query={batchQuery}
            busy={refreshing}
            onQuery={setBatchQuery}
            onOpenOrder={showOrder}
            onSaveColor={(batch, color) =>
              send(
                null,
                `/api/admin/batches/${batch.id}`,
                "PATCH",
                { color, expected: batch.lid_crimp_color },
                `The color of batch ${batch.batch_number} is saved.`,
              )
            }
          />
        </>
      ) : (
        <>
          <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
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

      <div className="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Filter orders">
            {FILTERS.map((entry) => (
              <button
                key={entry.id}
            className="btn btn-quiet btn-sm !px-4"
                type="button"
                aria-pressed={filter === entry.id}
                onClick={() => setFilter(entry.id)}
              >
                {entry.label} ({summary.counts[entry.id]})
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted">{current.about}</p>

          <label className="field mt-5 max-w-md">
            Search company, contact, order, tracking or batch number
            <input
              className="input input-sm"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={200}
            />
          </label>

          {searching && (batchFound || (visible.length > 0 && found.length > visible.length)) ? (
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {visible.length > 0 && found.length > visible.length ? (
                <button className="text-link" type="button" onClick={() => setFilter("all")}>
                  Showing {visible.length} of {found.length} matches. Show all {found.length}
                </button>
              ) : null}
              {batchFound ? (
                <button
                  className="text-link"
                  type="button"
                  onClick={() => {
                    setBatchQuery(query.trim());
                    switchView("batches");
                  }}
                >
                  See every order with batch “{query.trim()}”
                </button>
              ) : null}
            </p>
          ) : null}

          {noticeBox}

          {visible.length === 0 ? (
        <div className="empty-panel mt-5 !px-5 !py-10 text-muted">
              {orders.length === 0 ? (
                <p>No orders yet. An order appears here when a customer submits one.</p>
              ) : searching ? (
                <p>
                  No match for “{query.trim()}” under {current.label}.{" "}
                  {filter !== "all" && found.length > 0 ? (
                <button className="text-link" type="button" onClick={() => setFilter("all")}>
                      Show {found.length} under All
                    </button>
                  ) : null}
                </p>
              ) : (
                <p>{filter === "outstanding" ? "Nothing outstanding. Every order is paid and shipped." : `No orders under ${current.label}.`}</p>
              )}
            </div>
          ) : (
        <ul className="desk-list mt-5">
              {visible.map(({ order, standing }) => (
                <OrderRow
                  key={order.id}
                  order={order}
                  standing={standing}
                  emails={emails[order.id] ?? []}
                  open={open.includes(order.id)}
                  refreshing={refreshing}
                  batches={batches}
                  query={query}
                  onToggle={() => toggle(order.id)}
                  send={(path, method, body, done) => send(order.id, `/api/admin/orders/${order.id}/${path}`, method, body, done)}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string | number; note: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[10px] border border-line bg-gray-50 px-3 py-4 sm:px-4">
      <dt className="text-[13px] font-medium text-heading">{label}</dt>
      <dd className="num mt-1 text-[17px] font-medium text-heading sm:text-xl [overflow-wrap:anywhere]">{value}</dd>
      <dd className="text-xs text-muted">{note}</dd>
    </div>
  );
}

const tones = {
  todo: "chip-denied",
  part: "chip-pending",
  done: "chip-approved",
  off: "",
};

function Label({ tone, children }: { tone: keyof typeof tones; children: React.ReactNode }) {
  return <span className={`chip !tracking-[0.06em] ${tones[tone]}`}>{children}</span>;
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
      {standing.batchMissing ? <Label tone="part">Batch missing</Label> : null}
    </>
  );
}

function OrderRow({
  order,
  standing,
  emails,
  open,
  refreshing,
  batches,
  query,
  onToggle,
  send,
}: {
  order: Order;
  standing: OrderStanding;
  emails: OrderEmail[];
  open: boolean;
  batches: Batch[];
  query: string;
  refreshing: boolean;
  onToggle: () => void;
  send: Send;
}) {
  const detailId = `order-${order.id}-details`;
  const matched = order.lines
    .map((line) => ({ ...line, batches: line.batches.filter((batch) => batchNumberMatches(batch.batch_number, query)) }))
    .filter((line) => line.batches.length > 0);
  const owes = !standing.cancelled && standing.owedCents !== 0;
  return (
    <li className="min-w-0 rounded-[10px] border border-line">
      <button
        className="flex w-full items-start gap-3 rounded-[10px] p-4 text-left transition-colors hover:bg-green-50"
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
      >
        <span aria-hidden="true" className={`mt-0.5 text-green-700 transition-transform ${open ? "rotate-90" : ""}`}>
          ▸
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <span className="min-w-0">
            <span className="block font-semibold text-heading [overflow-wrap:anywhere]">
              Order {order.id} · {order.company}
            </span>
            <span className="block text-sm text-muted">{formatOrderDate(order.created_at)}</span>
            <span className="mt-2 flex flex-wrap gap-2">
              <StandingLabels order={order} standing={standing} />
            </span>
          </span>
          <span className="tabular-nums sm:ml-auto sm:text-right">
            <span className="block font-medium text-heading">
              {standing.totalCents === null ? "Price not set" : `Total ${usd(standing.totalCents)}`}
            </span>
            {owes ? (
              <span className="block text-sm font-medium text-danger">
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
      {matched.length > 0 ? (
        <ul className="space-y-1 px-4 pb-4 pl-11 text-sm" aria-label={`Matching batches on order ${order.id}`}>
          {matched.map((line) => (
            <li key={line.id}>
              {line.product_name || "Untitled product"}
              <LineBatches line={line} />
            </li>
          ))}
        </ul>
      ) : null}
      <div id={detailId} hidden={!open}>
        {open ? <OrderDetails order={order} batches={batches} standing={standing} emails={emails} refreshing={refreshing} send={send} /> : null}
      </div>
    </li>
  );
}

function LineBatches({ line }: { line: OrderLine }) {
  return (
    <ul className="text-muted">
      {line.batches.map((batch) => (
        <li key={batch.batch_id} className="[overflow-wrap:anywhere]">
          Batch {batch.batch_number} · {colorLabel(batch.lid_crimp_color)} · Quantity {batch.quantity}
        </li>
      ))}
    </ul>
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
              <a className="num text-link [overflow-wrap:anywhere]" href={url} target="_blank" rel="noopener noreferrer">
                {number}
              </a>
            ) : (
              <span className="num [overflow-wrap:anywhere]">{number}</span>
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
  const label = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy";
  return (
    <button className="btn btn-quiet !min-h-8 !px-3 !py-1 !text-xs" type="button" aria-label={`${label}: tracking number ${value}`} onClick={copy}>
      <span aria-live="polite">{label}</span>
    </button>
  );
}

function OrderDetails({
  order,
  batches,
  standing,
  emails,
  refreshing,
  send,
}: {
  order: Order;
  batches: Batch[];
  standing: OrderStanding;
  emails: OrderEmail[];
  refreshing: boolean;
  send: Send;
}) {
  const [editing, setEditing] = useState<"payment" | "shipping" | "batches" | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const { payment, shipment } = order;
  const name = `Order ${order.id}`;

  async function save(path: "payment" | "shipping" | "batches", body: unknown, done: string) {
    const error = await send(path, "PUT", body, done);
    if (!error) setEditing(null);
    return error;
  }

  return (
    <div className="grid gap-5 border-t border-line p-4 text-sm sm:p-5 lg:grid-cols-2">
      <div>
        <h3 className="text-[15px] font-semibold text-heading">Items</h3>
        <ul className="mt-2 divide-y divide-line/70">
          {order.lines.map((line) => (
            <li key={line.id} className="flex justify-between gap-4 py-1.5">
              <span>
                {line.quantity} × {line.product_name || "Untitled product"}
                {line.sku ? <span className="text-muted"> · {line.sku}</span> : null}
                {line.batches.length > 0 ? (
                  <LineBatches line={line} />
                ) : (
                  <span className="block text-muted">No batch number</span>
                )}
                {unassigned(line) > 0 ? <span className="block text-[#6b4e00]">{unassigned(line)} without a batch number</span> : null}
              </span>
              <span className="num shrink-0">
                {line.unit_price_cents === null ? "Price not set" : usd(line.unit_price_cents * line.quantity)}
              </span>
            </li>
          ))}
        </ul>
        {standing.cancelled || editing === "batches" ? null : (
          <button className={`mt-3 ${button}`} type="button" disabled={refreshing} onClick={() => setEditing("batches")}>
            {order.lines.some((line) => line.batches.length > 0) ? "Edit batch numbers" : "Add batch numbers"}
          </button>
        )}{" "}
        <button className={`mt-3 ${button}`} type="button" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
          {showHistory ? "Hide batch history" : "Batch history"}
        </button>
        {showHistory ? <BatchHistory url={`/api/admin/orders/${order.id}/batches`} version={order} /> : null}
      </div>

      <div className="space-y-4">
        <div>
          <h3 className="text-[15px] font-semibold text-heading">Contact</h3>
          <p className="mt-2 [overflow-wrap:anywhere]">
            {[order.contact_name, order.contact_email, order.contact_phone].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div>
          <h3 className="text-[15px] font-semibold text-heading">Ship to</h3>
          <div className="mt-2">
            {order.ship_to ? <AddressLines address={order.ship_to} /> : <p className="text-muted">No address on this order.</p>}
          </div>
        </div>
        <div>
          <h3 className="text-[15px] font-semibold text-heading">Order notes</h3>
          <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{order.notes || "None"}</p>
        </div>
      </div>

      {editing === "batches" && !standing.cancelled ? (
        <section className="min-w-0 rounded-[10px] border border-line bg-gray-50 p-4 sm:p-5 lg:col-span-2" aria-label={`${name} batch numbers`}>
          <h3 className="text-[15px] font-semibold text-heading">Batch numbers and lid/crimp colors</h3>
          <BatchesForm
            order={order}
            batches={batches}
            busy={refreshing}
            onCancel={() => setEditing(null)}
            onSave={(body) => save("batches", body, `${name} batch numbers are saved.`)}
          />
        </section>
      ) : null}

      <section className="min-w-0 rounded-[10px] border border-line bg-gray-50 p-4 sm:p-5" aria-label={`${name} payment`}>
        <h3 className="text-[15px] font-semibold text-heading">Payment</h3>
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

      <section className="min-w-0 rounded-[10px] border border-line bg-gray-50 p-4 sm:p-5" aria-label={`${name} shipping`}>
        <h3 className="text-[15px] font-semibold text-heading">Shipping</h3>
        {shipment ? (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 [overflow-wrap:anywhere]">
            <Detail label="Ship date" value={formatDay(shipment.shipped_on)} />
            <Detail label="Carrier" value={carrierLabel(shipment.carrier)} />
            <Detail label="Tracking" value={shipment.tracking_numbers.join(", ") || "Not added yet"} />
          </dl>
        ) : (
          <p className="mt-2 text-muted">Not shipped yet.</p>
        )}
        {standing.cancelled ? null : editing === "shipping" ? (
          <ShippingForm
            order={order}
            batches={batches}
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
            question={`Cancel order ${order.id} for ${order.company}? It leaves every list except All and counts toward no totals. The customer is emailed, and you can restore it later.`}
            confirmLabel="Yes, cancel order"
            offerQuiet
            onConfirm={(quiet) =>
              send("status", "PUT", { status: "cancelled", notifyCustomer: !quiet }, `${name} is cancelled.`)
            }
          />
        )}
      </div>

      <CustomerEmails emails={emails} />
    </div>
  );
}

const EMAIL_STATUS: Record<OrderEmail["status"], { label: string; tone: keyof typeof tones }> = {
  pending: { label: "Sending", tone: "part" },
  sent: { label: "Sent", tone: "done" },
  failed: { label: "Failed", tone: "todo" },
  opted_out: { label: "Not sent: customer opted out", tone: "off" },
  skipped: { label: "Not sent", tone: "off" },
};

const SKIP_REASONS: Record<NonNullable<OrderEmail["reason"]>, string> = {
  operator: "Not sent: you chose not to email",
  no_recipient: "Not sent: no email address",
  not_configured: "Not sent: email is not set up",
  preview: "Not sent: preview",
};

const emailTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Chicago",
  timeZoneName: "short",
});

function CustomerEmails({ emails }: { emails: OrderEmail[] }) {
  return (
    <section className="min-w-0 lg:col-span-2" aria-label="Customer emails">
      <h3 className="text-[15px] font-semibold text-heading">Customer emails</h3>
      {emails.length === 0 ? (
        <p className="mt-2 text-muted">None yet. The customer is emailed when the order is paid, shipped, cancelled or restored.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line/70">
          {[...emails].reverse().map((email) => {
            const status = EMAIL_STATUS[email.status];
            const label = email.status === "skipped" && email.reason ? SKIP_REASONS[email.reason] : status.label;
            return (
              <li key={email.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0">
                  <span className="font-medium text-heading">{EVENT_LABELS[email.event]}</span>
                  <span className="block text-muted [overflow-wrap:anywhere]">
                    {emailTime.format(new Date(email.created_at))}
                    {email.recipient ? ` · ${email.recipient}` : ""}
                  </span>
                </span>
                <Label tone={status.tone}>{label}</Label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Only for a line that has some batches: a line with none already says so.
function unassigned(line: OrderLine): number {
  if (line.batches.length === 0) return 0;
  return line.quantity - line.batches.reduce((sum, batch) => sum + batch.quantity, 0);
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
  offerQuiet = false,
  onConfirm,
}: {
  label: string;
  question: string | null;
  confirmLabel: string;
  // Shows "Don't email the customer" beside the confirm button.
  offerQuiet?: boolean;
  onConfirm: (quiet: boolean) => Promise<string | null>;
}) {
  const [asking, setAsking] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    setError("");
    setPending(true);
    const problem = await onConfirm(quiet);
    setPending(false);
    if (problem) setError(problem);
    else setAsking(false);
  }

  const problem = error ? (
    <p className="mt-2 text-danger" role="alert">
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
    <div className="notice notice-error w-full">
      <p>{question}</p>
      {offerQuiet ? <QuietBox checked={quiet} onChange={setQuiet} /> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-danger btn-sm" type="button" disabled={pending} onClick={run}>
          {confirmLabel}
        </button>
        <button className={button} type="button" disabled={pending} autoFocus onClick={() => setAsking(false)}>
          Keep as is
        </button>
      </div>
      {problem}
    </div>
  );
}
