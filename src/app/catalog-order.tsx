"use client";

import { FormEvent, useMemo, useState } from "react";
import type { AccessAccount } from "@/lib/access";
import type { SavedAddress } from "@/lib/address-format";
import type { Product } from "@/lib/types";
import { formatMoney } from "@/lib/validate";
import type { PaymentMethods as Methods } from "@/lib/payment-methods";
import type { CatalogCoa } from "@/lib/coa-format";
import { CatalogCoas } from "./catalog-coas";
import { coaLibrary } from "./coa-library";
import { PaymentMethods } from "./payment-methods";
import { ShipToPicker } from "./ship-to-picker";

export function CatalogOrder({
  products,
  viewerName,
  simulated,
  account,
  coas,
  addresses,
}: {
  products: Product[];
  viewerName: string;
  simulated: boolean;
  account: AccessAccount | null;
  coas: Record<number, CatalogCoa[]>;
  // Saved addresses of a password customer; null for a viewer without an address book.
  addresses: SavedAddress[] | null;
}) {
  const [onlyWithCoa, setOnlyWithCoa] = useState(false);
  const [shipToId, setShipToId] = useState<number | null>(
    addresses?.find((address) => address.is_default)?.id ?? addresses?.[0]?.id ?? null,
  );
  const [company, setCompany] = useState(account?.company ?? "");
  const [contactName, setContactName] = useState(account?.contact_name ?? "");
  const [contactEmail, setContactEmail] = useState(account?.contact_email ?? "");
  const [contactPhone, setContactPhone] = useState(account?.contact_phone ?? "");
  const [notes, setNotes] = useState("");
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [message, setMessage] = useState("");
  const [paymentMethods, setPaymentMethods] = useState<Methods | null>(null);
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
    setPaymentMethods(null);
    if (addresses && shipToId === null) {
      setError("Choose a shipping address, or add one.");
      return;
    }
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
          shipToAddressId: shipToId,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        id?: number;
        paymentMethods?: Methods;
      };
      if (!response.ok) {
        setError(payload.error || "The order could not be submitted.");
        return;
      }
      setMessage(`Order ${payload.id} was submitted.`);
      setPaymentMethods(payload.paymentMethods ?? null);
      setQuantities({});
      setNotes("");
    } finally {
      setPending(false);
    }
  }

  // Unit and test columns appear once any product has a value to show in them.
  const showUnits = products.some((product) => product.unit?.trim());
  const showTests = products.some((product) => product.tests.length > 0);

  function setQuantity(productId: number, value: string) {
    setQuantities((current) => ({ ...current, [productId]: value }));
  }

  function step(productId: number, change: number) {
    const next = Math.max(0, Math.floor(Number(quantities[productId]) || 0) + change);
    setQuantity(productId, next === 0 ? "" : String(next));
  }

  const selectedLabel = `${selectedCount} product${selectedCount === 1 ? "" : "s"} selected`;
  const withCoa = coaLibrary(products, coas);
  const shownProducts = onlyWithCoa ? products.filter((product) => (coas[product.id]?.length ?? 0) > 0) : products;

  return (
    <div className="container-wide page-section">
      <header className="max-w-3xl">
        <h1 className="headline">Wholesale catalog</h1>
        <p className="lede mt-4">
          Enter quantities and submit your order. Items are in 10 packs unless otherwise specified.
        </p>
        {viewerName ? (
          <p className="mt-3 text-sm text-muted">
            Signed in as {viewerName}
            {simulated ? " (simulated local viewer)" : ""}.
          </p>
        ) : null}
      </header>

      <div className="mt-10 grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-labelledby="products-heading">
          <h2 id="products-heading" className="sr-only">
            Products
          </h2>
          {withCoa.length > 0 ? (
            <div className="notice mb-4 flex flex-wrap items-center justify-between gap-3" data-testid="catalog-coa-summary">
              <p className="text-sm">
                You have certificates of analysis for{" "}
                <span className="font-semibold">
                  {withCoa.length} of {products.length} products
                </span>
                . They are marked <span className="chip chip-approved">COA on file</span>
                {addresses ? (
                  <>
                    {" "}
                    and listed in your{" "}
                    <a className="text-link" href="/account#coa-library">
                      COA library
                    </a>
                  </>
                ) : null}
                .
              </p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-green-600"
                  checked={onlyWithCoa}
                  onChange={(event) => setOnlyWithCoa(event.target.checked)}
                />
                Only products with a COA
              </label>
            </div>
          ) : null}
          {products.length === 0 ? (
            <div className="empty-panel">
              <p className="text-muted">The catalog is empty. No products have been added yet.</p>
            </div>
          ) : (
            <div className="card overflow-clip">
              <table className="data-table catalog-table" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">Product</th>
                    <th role="columnheader">SKU</th>
                    {showUnits ? <th role="columnheader">Unit</th> : null}
                    <th role="columnheader">Price</th>
                    {showTests ? <th role="columnheader">Tests</th> : null}
                    <th role="columnheader" className="w-44">Quantity</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {shownProducts.map((product) => {
                    const name = product.name || "Untitled product";
                    const quantity = quantities[product.id] ?? "";
                    const hasCoa = (coas[product.id]?.length ?? 0) > 0;
                    return (
                      <tr key={product.id} role="row" data-selected={Number(quantity) > 0} data-has-coa={hasCoa || undefined}>
                        <td role="cell" className="cell-name">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-heading">{name}</span>
                            {hasCoa ? (
                              <span className="chip chip-approved" title="A certificate of analysis is on file for you">
                                COA on file
                              </span>
                            ) : null}
                          </div>
                          {product.description ? <div className="mt-1 text-sm text-muted">{product.description}</div> : null}
                          <CatalogCoas coas={coas[product.id]} productName={name} />
                        </td>
                        <td role="cell" className="cell-sku num text-[13px] text-muted">{product.sku || ""}</td>
                        {showUnits ? <td role="cell" className="cell-unit text-sm">{product.unit || ""}</td> : null}
                        <td role="cell" className="cell-price price">
                          {product.price_cents === null ? "" : `$${formatMoney(product.price_cents)}`}
                        </td>
                        {showTests ? (
                          <td role="cell" className="cell-tests text-sm text-muted">
                            {product.tests.map((test) => test.name || "Untitled test").join(", ")}
                          </td>
                        ) : null}
                        <td role="cell" className="cell-qty">
                          <div className="stepper">
                            <button
                              type="button"
                              tabIndex={-1}
                              aria-label={`Remove one ${name}`}
                              disabled={!(Number(quantity) > 0)}
                              onClick={() => step(product.id, -1)}
                            >
                              −
                            </button>
                            <input
                              inputMode="numeric"
                              min={0}
                              type="number"
                              placeholder="0"
                              value={quantity}
                              onChange={(event) => setQuantity(product.id, event.target.value)}
                              aria-label={`Quantity for ${name}`}
                            />
                            <button type="button" tabIndex={-1} aria-label={`Add one ${name}`} onClick={() => step(product.id, 1)}>
                              +
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section
          id="order-form"
          className="card bg-gray-50 p-5 sm:p-6 xl:sticky xl:top-[calc(var(--header-height)+1.5rem)] xl:max-h-[calc(100dvh-var(--header-height)-3rem)] xl:overflow-y-auto"
        >
          <h2 className="card-title">Order form</h2>
          <p className="mt-1 text-sm text-muted">Enter the company, a contact, and quantities from the catalog.</p>
          <form className="mt-4 grid gap-3" onSubmit={onSubmit}>
            <label className="field">
              Company
              <input
                className="input input-sm"
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                autoComplete="organization"
                required
                maxLength={200}
              />
            </label>
            <label className="field">
              Contact
              <input
                className="input input-sm"
                value={contactName}
                onChange={(event) => setContactName(event.target.value)}
                autoComplete="name"
                required
                maxLength={200}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">
                Email
                <input
                  className="input input-sm"
                  type="email"
                  value={contactEmail}
                  onChange={(event) => setContactEmail(event.target.value)}
                  autoComplete="email"
                  maxLength={200}
                />
              </label>
              <label className="field">
                Phone
                <input
                  className="input input-sm"
                  type="tel"
                  value={contactPhone}
                  onChange={(event) => setContactPhone(event.target.value)}
                  autoComplete="tel"
                  maxLength={40}
                />
              </label>
            </div>
            {addresses ? <ShipToPicker initial={addresses} value={shipToId} onChange={setShipToId} /> : null}
            <label className="field">
              Notes
              <textarea
                className="input input-sm !min-h-16"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
              />
            </label>
            {products.length === 0 ? (
              <p className="text-sm text-muted">Quantities will appear here after products are added to the catalog.</p>
            ) : (
              <p className="num border-t border-line pt-3 text-sm text-heading">{selectedLabel}</p>
            )}
            <div className="grid gap-3" aria-live="polite">
              {error ? <p className="notice notice-error">{error}</p> : null}
              {message ? <p className="notice notice-success font-medium">{message}</p> : null}
              {paymentMethods ? <PaymentMethods methods={paymentMethods} level={3} /> : null}
            </div>
            <button className="btn btn-block" type="submit" disabled={pending || products.length === 0}>
              {pending ? "Submitting…" : "Submit order"}
            </button>
          </form>
        </section>
      </div>

      {selectedCount > 0 ? (
        <div className="sticky bottom-4 z-10 mt-6 flex items-center justify-between gap-3 rounded-full bg-forest-800 py-2 pr-2 pl-5 text-white shadow-float xl:hidden">
          <span className="num text-[13px]">{selectedLabel}</span>
          <a className="btn btn-sm" href="#order-form">
            Order form
          </a>
        </div>
      ) : null}
    </div>
  );
}
