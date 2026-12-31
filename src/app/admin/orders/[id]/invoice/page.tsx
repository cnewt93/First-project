import Link from "next/link";
import type { ReactNode } from "react";
import { adminFromPage } from "@/lib/admin-session";
import { getOrder, orderTotalCents } from "@/lib/orders";
import { getPaymentDetails } from "@/lib/payment";
import { formatInvoiceDate, formatMoney, parseId } from "@/lib/validate";
import { PageBand } from "../../../../ui";

export const dynamic = "force-dynamic";

function money(cents: number | null): string {
  return cents === null ? "—" : `$${formatMoney(cents)}`;
}

function InvoiceNotice({ children }: { children: ReactNode }) {
  return (
    <>
      <PageBand trail={[{ label: "Home", href: "/" }, { label: "Admin", href: "/admin" }, { label: "Invoice" }]} />
      <div className="container-page page-section">
        <section className="empty-panel">
          <h1 className="headline-sm">Invoice</h1>
          {children}
        </section>
      </div>
    </>
  );
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await adminFromPage();
  if (!admin) {
    return (
      <InvoiceNotice>
        <p className="text-muted">This invoice is for the wholesale operator.</p>
      </InvoiceNotice>
    );
  }

  const { id: rawId } = await params;
  const id = parseId(rawId);
  const stage = admin.stage;
  const order = id ? await getOrder(stage, id) : null;
  if (!order) {
    return (
      <InvoiceNotice>
        <p className="text-muted">That order was not found.</p>
        <Link className="btn btn-quiet" href="/admin">
          Back to admin
        </Link>
      </InvoiceNotice>
    );
  }

  const total = orderTotalCents(order);
  const paymentDetails = await getPaymentDetails(stage);
  const itemCount = order.lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <>
      <PageBand
        trail={[
          { label: "Home", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "Orders", href: "/admin#orders" },
          { label: `Order ${order.id}` },
        ]}
      />
      <div className="container-page page-section !max-w-[960px] !pt-8 sm:!pt-10">
        <div className="mb-6 flex flex-wrap justify-between gap-3 print:hidden">
          <Link className="btn btn-quiet btn-sm" href="/admin">
            Back to admin
          </Link>
          <a className="btn btn-sm" href={`/api/admin/orders/${order.id}/invoice`}>
            Download invoice PDF
          </a>
        </div>

        <article className="invoice card p-6 shadow-float sm:p-12">
          <div className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-green-600 pb-7">
            <img src="/orbitrex-peptides.png" alt="Orbitrex Peptides" width={329} height={83} className="h-14 w-auto" />
            <div className="text-left sm:text-right">
              <p className="eyebrow">Invoice</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight">Order {order.id}</h1>
              <p className="mt-1 text-muted">{formatInvoiceDate(order.created_at)}</p>
            </div>
          </div>

          <div className="mt-8 grid gap-8 sm:grid-cols-2 print:grid-cols-2">
            <section>
              <h2 className="meta-label">Bill to</h2>
              <p className="mt-2 text-xl font-semibold text-heading">{order.company}</p>
              <p className="mt-1">{order.contact_name}</p>
              {order.contact_email ? <p className="break-words">{order.contact_email}</p> : null}
              {order.contact_phone ? <p>{order.contact_phone}</p> : null}
            </section>
            <section className="sm:text-right print:text-right">
              <h2 className="meta-label">Order details</h2>
              <div className="mt-2 grid gap-1">
                <p>Items ordered: {itemCount}</p>
                <p>Lines: {order.lines.length}</p>
              </div>
            </section>
          </div>

          <div className="mt-9 hidden sm:block print:block">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>SKU</th>
                  <th className="!text-right">Qty</th>
                  <th className="!text-right">Unit price</th>
                  <th className="!text-right">Amount</th>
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
                    <tr key={line.id}>
                      <td className="font-semibold text-heading">{line.product_name || "Untitled product"}</td>
                      <td className="num text-[13px] text-muted">{line.sku || "—"}</td>
                      <td className="num text-right">{qty}</td>
                      <td className="num text-right">{money(line.unit_price_cents)}</td>
                      <td className="num text-right font-medium">{money(lineTotal)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="mt-8 divide-y divide-line border-y border-line sm:hidden print:hidden">
            {order.lines.map((line) => {
              const lineTotal =
                line.unit_price_cents === null ? null : line.unit_price_cents * line.quantity;
              const qty = line.unit?.trim()
                ? `${line.quantity} ${line.unit.trim()}`
                : String(line.quantity);
              return (
                <li key={line.id} className="py-4">
                  <p className="font-semibold text-heading">{line.product_name || "Untitled product"}</p>
                  <p className="num mt-0.5 text-[13px] text-muted">SKU {line.sku || "—"}</p>
                  <dl className="mt-3 grid grid-cols-3 gap-2">
                    <div>
                      <dt className="text-[13px] text-muted">Qty</dt>
                      <dd className="num">{qty}</dd>
                    </div>
                    <div>
                      <dt className="text-[13px] text-muted">Unit price</dt>
                      <dd className="num">{money(line.unit_price_cents)}</dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-[13px] text-muted">Amount</dt>
                      <dd className="num font-medium">{money(lineTotal)}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>

          <div className="mt-6 flex justify-end">
            <div className="flex w-full max-w-sm items-baseline justify-between gap-4 rounded-[10px] border border-green-200 bg-green-50 px-5 py-4">
              <span className="font-semibold text-heading">Total</span>
              <span className="num text-2xl font-semibold text-heading">
                {total === null ? "Prices not set" : `$${formatMoney(total)}`}
              </span>
            </div>
          </div>

          {order.notes ? (
            <section className="mt-9">
              <h2 className="meta-label">Notes</h2>
              <p className="mt-2 whitespace-pre-wrap break-words">{order.notes}</p>
            </section>
          ) : null}

          {paymentDetails ? (
            <section className="mt-8 border-t border-line pt-6">
              <h2 className="meta-label">Payment</h2>
              <p className="mt-2 whitespace-pre-wrap break-words">{paymentDetails}</p>
            </section>
          ) : null}
        </article>
      </div>
    </>
  );
}
