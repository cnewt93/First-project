"use client";

import { FormEvent, useMemo, useState } from "react";
import type { AccessAccount } from "@/lib/access";
import type { Product } from "@/lib/types";
import { formatMoney } from "@/lib/validate";

export function CatalogOrder({
  products,
  viewerName,
  simulated,
  account,
}: {
  products: Product[];
  viewerName: string;
  simulated: boolean;
  account: AccessAccount | null;
}) {
  const [company, setCompany] = useState(account?.company ?? "");
  const [contactName, setContactName] = useState(account?.contact_name ?? "");
  const [contactEmail, setContactEmail] = useState(account?.contact_email ?? "");
  const [contactPhone, setContactPhone] = useState(account?.contact_phone ?? "");
  const [notes, setNotes] = useState("");
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [message, setMessage] = useState("");
  const [paymentDetails, setPaymentDetails] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const selectedCount = useMemo(
    () => Object.values(quantities).filter((value) => Number(value) > 0).length,
    [quantities],
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    setPaymentDetails("");
    setPending(true);
    try {
      const lines = products
        .map((product) => ({
          productId: product.id,
          quantity: Number(quantities[product.id] || 0),
        }))
        .filter((line) => line.quantity > 0);
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          company,
          contactName,
          contactEmail,
          contactPhone,
          notes,
          lines,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        id?: number;
        paymentDetails?: string;
      };
      if (!response.ok) {
        setError(payload.error || "The order could not be submitted.");
        return;
      }
      setMessage(`Order ${payload.id} was submitted.`);
      setPaymentDetails(payload.paymentDetails?.trim() ?? "");
      setQuantities({});
      setNotes("");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm text-muted">Shared catalog</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Wholesale catalog</h1>
        <p className="mt-2 max-w-2xl text-muted">
          Counterparties use this page to review products and send an order. Items are in 10 packs unless otherwise specified. Test fields stay blank until they are added in admin.
        </p>
        {viewerName ? (
          <p className="mt-3 text-sm text-muted">
            Viewing as {viewerName}
            {simulated ? " (simulated local viewer)" : ""}.
          </p>
        ) : null}
      </section>

      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Catalog</h2>
        {products.length === 0 ? (
          <p className="mt-3 text-muted">The catalog is empty. No products have been added yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="py-2 pr-3 font-medium">Product</th>
                  <th className="py-2 pr-3 font-medium">SKU</th>
                  <th className="py-2 pr-3 font-medium">Unit</th>
                  <th className="py-2 pr-3 font-medium">Price</th>
                  <th className="py-2 pr-3 font-medium">Tests</th>
                  <th className="py-2 font-medium">Quantity</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.id} className="border-b border-line/70 align-top">
                    <td className="py-3 pr-3">
                      <div>{product.name || "Untitled product"}</div>
                      {product.description ? <div className="mt-1 text-muted">{product.description}</div> : null}
                    </td>
                    <td className="py-3 pr-3">{product.sku || ""}</td>
                    <td className="py-3 pr-3">{product.unit || ""}</td>
                    <td className="py-3 pr-3">{product.price_cents === null ? "" : `$${formatMoney(product.price_cents)}`}</td>
                    <td className="py-3 pr-3">
                      {product.tests.length === 0
                        ? ""
                        : product.tests.map((test) => test.name || "Untitled test").join(", ")}
                    </td>
                    <td className="py-3">
                      <input
                        className="w-24 rounded-lg border border-line bg-paper px-2 py-1"
                        inputMode="numeric"
                        min={0}
                        type="number"
                        value={quantities[product.id] ?? ""}
                        onChange={(event) =>
                          setQuantities((current) => ({ ...current, [product.id]: event.target.value }))
                        }
                        aria-label={`Quantity for ${product.name || "untitled product"}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Order form</h2>
        <p className="mt-2 text-muted">Enter the company, a contact, and quantities from the catalog.</p>
        <form className="mt-4 grid gap-4" onSubmit={onSubmit}>
          <label className="grid gap-1 text-sm">
            Company
            <input
              className="rounded-lg border border-line bg-paper px-3 py-2"
              value={company}
              onChange={(event) => setCompany(event.target.value)}
              required
              maxLength={200}
            />
          </label>
          <label className="grid gap-1 text-sm">
            Contact
            <input
              className="rounded-lg border border-line bg-paper px-3 py-2"
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              required
              maxLength={200}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Email
              <input
                className="rounded-lg border border-line bg-paper px-3 py-2"
                type="email"
                value={contactEmail}
                onChange={(event) => setContactEmail(event.target.value)}
                maxLength={200}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Phone
              <input
                className="rounded-lg border border-line bg-paper px-3 py-2"
                value={contactPhone}
                onChange={(event) => setContactPhone(event.target.value)}
                maxLength={40}
              />
            </label>
          </div>
          <label className="grid gap-1 text-sm">
            Notes
            <textarea
              className="min-h-24 rounded-lg border border-line bg-paper px-3 py-2"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
            />
          </label>
          {products.length === 0 ? (
            <p className="text-sm text-muted">Quantities will appear here after products are added to the catalog.</p>
          ) : (
            <p className="text-sm text-muted">{selectedCount} product{selectedCount === 1 ? "" : "s"} selected.</p>
          )}
          {error ? <p className="text-sm text-red-800">{error}</p> : null}
          {message ? <p className="text-sm text-accent">{message}</p> : null}
          {paymentDetails ? (
            <div className="rounded-xl border border-line bg-paper p-3 text-sm">
              <p className="font-medium">Payment details</p>
              <p className="mt-1 whitespace-pre-wrap">{paymentDetails}</p>
            </div>
          ) : null}
          <button
            className="w-fit rounded-lg bg-accent px-4 py-2 text-accent-ink disabled:opacity-60"
            type="submit"
            disabled={pending || products.length === 0}
          >
            {pending ? "Submitting…" : "Submit order"}
          </button>
        </form>
      </section>
    </div>
  );
}
