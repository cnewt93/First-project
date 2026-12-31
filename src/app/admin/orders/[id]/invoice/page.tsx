import { headers } from "next/headers";
import Link from "next/link";
import { dataStage, isAdmin, viewerFromHeaders } from "@/lib/auth";
import { getOrder, orderTotalCents } from "@/lib/orders";
import { getPaymentDetails } from "@/lib/payment";
import { formatInvoiceDate, formatMoney, parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

function money(cents: number | null): string {
  return cents === null ? "—" : `$${formatMoney(cents)}`;
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer || !isAdmin(viewer)) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Invoice</h1>
        <p className="mt-3 text-muted">This invoice is for the wholesale operator.</p>
      </section>
    );
  }

  const { id: rawId } = await params;
  const id = parseId(rawId);
  const stage = dataStage(viewer);
  const order = id ? await getOrder(stage, id) : null;
  if (!order) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Invoice</h1>
        <p className="mt-3 text-muted">That order was not found.</p>
        <Link className="mt-4 inline-block text-sm underline" href="/admin">
          Back to admin
        </Link>
      </section>
    );
  }

  const total = orderTotalCents(order);
  const paymentDetails = await getPaymentDetails(stage);
  const itemCount = order.lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <article className="rounded-2xl border border-line bg-card p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-6 border-b border-line pb-6">
        <img src="/orbitrex-peptides.png" alt="Orbitrex Peptides" className="h-12 w-auto" />
        <div className="text-left sm:text-right">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-accent">Invoice</p>
          <h1 className="mt-1 text-3xl font-semibold">Order {order.id}</h1>
          <p className="mt-2 text-sm text-muted">{formatInvoiceDate(order.created_at)}</p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Bill to</h2>
          <p className="mt-2 text-lg font-semibold">{order.company}</p>
          <p className="mt-1 text-sm">{order.contact_name}</p>
          {order.contact_email ? <p className="text-sm">{order.contact_email}</p> : null}
          {order.contact_phone ? <p className="text-sm">{order.contact_phone}</p> : null}
        </section>
        <section className="sm:text-right">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Order details</h2>
          <dl className="mt-2 grid gap-1 text-sm">
            <div>Items ordered: {itemCount}</div>
            <div>Lines: {order.lines.length}</div>
          </dl>
        </section>
      </div>

      <div className="mt-8 hidden overflow-x-auto sm:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-paper/70 text-muted">
              <th className="px-3 py-3 font-medium">Item</th>
              <th className="px-3 py-3 font-medium">SKU</th>
              <th className="px-3 py-3 text-right font-medium">Qty</th>
              <th className="px-3 py-3 text-right font-medium">Unit price</th>
              <th className="px-3 py-3 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => {
              const lineTotal =
                line.unit_price_cents === null ? null : line.unit_price_cents * line.quantity;
              const qty = line.unit?.trim()
                ? `${line.quantity} ${line.unit.trim()}`
                : String(line.quantity);
              return (
                <tr key={line.id} className="border-b border-line/70">
                  <td className="px-3 py-3 font-medium">{line.product_name || "Untitled product"}</td>
                  <td className="px-3 py-3 text-muted">{line.sku || "—"}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{qty}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(line.unit_price_cents)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(lineTotal)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="mt-8 grid gap-3 sm:hidden">
        {order.lines.map((line) => {
          const lineTotal =
            line.unit_price_cents === null ? null : line.unit_price_cents * line.quantity;
          const qty = line.unit?.trim()
            ? `${line.quantity} ${line.unit.trim()}`
            : String(line.quantity);
          return (
            <li key={line.id} className="rounded-xl border border-line px-4 py-3">
              <p className="font-medium">{line.product_name || "Untitled product"}</p>
              <p className="mt-1 text-sm text-muted">SKU {line.sku || "—"}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-muted">Qty</dt>
                  <dd className="tabular-nums">{qty}</dd>
                </div>
                <div>
                  <dt className="text-muted">Unit price</dt>
                  <dd className="tabular-nums">{money(line.unit_price_cents)}</dd>
                </div>
                <div className="text-right">
                  <dt className="text-muted">Amount</dt>
                  <dd className="tabular-nums">{money(lineTotal)}</dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ul>

      <div className="mt-6 flex justify-end">
        <div className="w-full max-w-xs rounded-xl border border-line bg-paper/60 px-4 py-3">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-sm text-muted">Total</span>
            <span className="text-xl font-semibold tabular-nums">
              {total === null ? "Prices not set" : `$${formatMoney(total)}`}
            </span>
          </div>
        </div>
      </div>

      {order.notes ? (
        <section className="mt-6">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Notes</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{order.notes}</p>
        </section>
      ) : null}

      {paymentDetails ? (
        <section className="mt-6 rounded-xl border border-line px-4 py-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Payment</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{paymentDetails}</p>
        </section>
      ) : null}

      <div className="mt-8 flex flex-wrap gap-3 text-sm print:hidden">
        <a className="rounded-lg bg-accent px-3 py-2 text-accent-ink" href={`/api/admin/orders/${order.id}/invoice`}>
          Download invoice PDF
        </a>
        <Link className="rounded-lg border border-line px-3 py-2" href="/admin">
          Back to admin
        </Link>
      </div>
    </article>
  );
}
