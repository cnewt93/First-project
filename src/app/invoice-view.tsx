import Link from "next/link";
import type { ReactNode } from "react";
import { shipToLines } from "@/lib/address-format";
import { orderTotalCents, type Order } from "@/lib/orders";
import type { PaymentMethods as Methods } from "@/lib/payment-methods";
import { formatInvoiceDate, formatMoney } from "@/lib/validate";
import { PaymentMethods } from "./payment-methods";
import { BrandLogo, PageBand } from "./ui";

function money(cents: number | null): string {
  return cents === null ? "—" : `$${formatMoney(cents)}`;
}

// The invoice as the operator and the customer both see it. Its PDF is invoicePdf.
export function InvoiceView({
  order,
  paymentMethods,
  trail,
  back,
  pdfHref,
  notice,
}: {
  order: Order;
  paymentMethods: Methods;
  trail: { label: string; href?: string }[];
  back: { href: string; label: string };
  pdfHref: string;
  notice?: ReactNode;
}) {
  const total = orderTotalCents(order);
  const itemCount = order.lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <>
      <PageBand trail={trail} />
      <div className="container-page page-section !max-w-[960px] !pt-8 sm:!pt-10">
        <div className="mb-6 flex flex-wrap justify-between gap-3 print:hidden">
          <Link className="btn btn-quiet btn-sm" href={back.href}>
            {back.label}
          </Link>
          <a className="btn btn-sm" href={pdfHref}>
            Download invoice PDF
          </a>
        </div>
        {notice}

        <article className="invoice card p-6 shadow-float sm:p-12">
          <div className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-green-600 pb-7">
            <span>
              <BrandLogo alt="Orbitrex Peptides" className="h-14 w-auto" />
            </span>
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
              {order.ship_to ? (
                <>
                  <h2 className="meta-label mt-6">Ship to</h2>
                  <div className="mt-2 break-words">
                    {shipToLines(order.ship_to).map((line, index) => (
                      <p key={index} className={index === 0 ? "font-semibold text-heading" : undefined}>
                        {line}
                      </p>
                    ))}
                    {order.ship_to.delivery_notes ? (
                      <p className="mt-1 whitespace-pre-wrap text-sm text-muted">Delivery notes: {order.ship_to.delivery_notes}</p>
                    ) : null}
                  </div>
                </>
              ) : null}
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

          <div className="mt-9">
            <PaymentMethods methods={paymentMethods} />
          </div>

          {order.notes ? (
            <section className="mt-8 border-t border-line pt-6">
              <h2 className="meta-label">Notes</h2>
              <p className="mt-2 whitespace-pre-wrap break-words">{order.notes}</p>
            </section>
          ) : null}
        </article>
      </div>
    </>
  );
}
