import Link from "next/link";
import { carrierLabel, methodLabel, orderStanding, trackingUrl, type OrderStanding } from "@/lib/order-status";
import type { Order } from "@/lib/orders";
import { formatInvoiceDate } from "@/lib/validate";
import { AddressLines } from "../address-form";
import { formatDay, usd } from "../admin/order-format";

const tones = {
  todo: "chip-pending",
  done: "chip-approved",
  off: "",
};

function Label({ tone, children }: { tone: keyof typeof tones; children: React.ReactNode }) {
  return <span className={`chip !tracking-[0.06em] ${tones[tone]}`}>{children}</span>;
}

function price(cents: number | null): string {
  return cents === null ? "Price not set" : usd(cents);
}

export function OrderHistory({ orders, limit }: { orders: Order[]; limit: number }) {
  if (orders.length === 0) {
    return (
      <p className="mt-2 text-muted">
        No orders yet. Orders you place from the{" "}
        <Link className="text-link" href="/catalog">
          catalog
        </Link>{" "}
        appear here.
      </p>
    );
  }
  return (
    <>
      <ul className="desk-list mt-5">
        {orders.map((order) => (
          <OrderCard key={order.id} order={order} standing={orderStanding(order)} />
        ))}
      </ul>
      {orders.length >= limit ? (
        <p className="mt-4 text-sm text-muted">Showing your {limit} most recent orders.</p>
      ) : null}
    </>
  );
}

function OrderCard({ order, standing }: { order: Order; standing: OrderStanding }) {
  const { payment, shipment } = order;
  return (
    <li className="desk-item" aria-labelledby={`order-${order.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <h3 id={`order-${order.id}`} className="text-[17px] font-semibold text-heading">
            Order {order.id}
          </h3>
          <p className="text-sm text-muted">{formatInvoiceDate(order.created_at)}</p>
        </div>
        <p className="num font-semibold text-heading">{standing.totalCents === null ? "Total not set" : `Total ${usd(standing.totalCents)}`}</p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {standing.cancelled ? (
          <Label tone="off">Cancelled</Label>
        ) : (
          <>
            {standing.payment === "paid" ? (
              <Label tone="done">Paid</Label>
            ) : standing.payment === "partial" ? (
              <Label tone="todo">Partly paid</Label>
            ) : (
              <Label tone="todo">Awaiting payment</Label>
            )}
            {shipment ? <Label tone="done">Shipped</Label> : <Label tone="todo">Not shipped yet</Label>}
          </>
        )}
      </div>

      <table className="data-table mt-4 text-sm [&_th]:whitespace-nowrap">
        <thead>
          <tr>
            <th>Item</th>
            <th className="!text-right">Qty</th>
            <th className="hidden !text-right sm:table-cell">Unit price</th>
            <th className="!text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line) => (
            <tr key={line.id} className="align-top">
              <td className="font-medium text-heading [overflow-wrap:anywhere]">
                {line.product_name || "Untitled product"}
                {line.sku ? <span className="num block text-[12px] font-normal text-muted">SKU {line.sku}</span> : null}
                <span className="num block text-[12px] font-normal text-muted sm:hidden">{price(line.unit_price_cents)} each</span>
              </td>
              <td className="num whitespace-nowrap text-right">
                {line.quantity}
                {line.unit?.trim() ? ` ${line.unit.trim()}` : ""}
              </td>
              <td className="num hidden whitespace-nowrap text-right sm:table-cell">{price(line.unit_price_cents)}</td>
              <td className="num whitespace-nowrap text-right font-medium">
                {line.unit_price_cents === null ? "—" : usd(line.unit_price_cents * line.quantity)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-5 grid gap-5 border-t border-line pt-5 text-sm sm:grid-cols-3">
        <div>
          <h4 className="meta-label">Payment</h4>
          {standing.cancelled ? (
            <p className="mt-2 text-muted">This order was cancelled.</p>
          ) : payment ? (
            <div className="mt-2">
              <p>
                {usd(payment.amount_cents)} received {formatDay(payment.paid_on)} by {methodLabel(payment.method)}
              </p>
              {standing.owedCents ? <p className="text-muted">{usd(standing.owedCents)} still due</p> : null}
            </div>
          ) : (
            <p className="mt-2 text-muted">No payment received yet. Payment details are on the invoice.</p>
          )}
        </div>
        <div>
          <h4 className="meta-label">Shipping</h4>
          {shipment ? (
            <div className="mt-2">
              <p>
                Shipped {formatDay(shipment.shipped_on)}
                {shipment.carrier === "other" ? "" : ` by ${carrierLabel(shipment.carrier)}`}
              </p>
              {shipment.tracking_numbers.length > 0 ? (
                <ul className="mt-1 grid gap-1">
                  {shipment.tracking_numbers.map((number) => {
                    const url = trackingUrl(shipment.carrier, number);
                    return (
                      <li key={number} className="[overflow-wrap:anywhere]">
                        {url ? (
                          <a className="text-link" href={url} target="_blank" rel="noopener noreferrer">
                            Track {number}
                          </a>
                        ) : (
                          <span>Tracking {number}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-muted">Tracking number not added yet.</p>
              )}
            </div>
          ) : (
            <p className="mt-2 text-muted">{standing.cancelled ? "Not shipped." : "Not shipped yet."}</p>
          )}
        </div>
        <div>
          <h4 className="meta-label">Ship to</h4>
          <div className="mt-2">
            {order.ship_to ? <AddressLines address={order.ship_to} /> : <p className="text-muted">No address on this order.</p>}
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Link className="btn btn-quiet btn-sm" href={`/account/orders/${order.id}/invoice`}>
          View invoice
        </Link>
        <a className="btn btn-quiet btn-sm" href={`/api/account/orders/${order.id}/invoice`}>
          Download invoice PDF
        </a>
      </div>
    </li>
  );
}
