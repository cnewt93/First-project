"use client";

import { FormEvent, useMemo, useState } from "react";
import type { AccessAccount } from "@/lib/access";
import type { Product } from "@/lib/types";
import { formatMoney } from "@/lib/validate";
import { ResetLink } from "./reset-link";

type CustomPrice = {
  viewer_sub: string;
  product_id: number;
  price_cents: number;
};

function accountEmail(account: AccessAccount) {
  return (account.contact_email || account.viewer_email || "").toLowerCase();
}

export function AdminAccess({
  products,
  accounts,
  customPrices,
  send,
  setMessage,
}: {
  products: Product[];
  accounts: AccessAccount[];
  customPrices: CustomPrice[];
  send: (url: string, method: string, body?: unknown) => Promise<boolean>;
  setMessage: (message: string) => void;
}) {
  const approved = accounts.filter((account) => account.status === "approved");
  const [selectedSub, setSelectedSub] = useState(approved[0]?.viewer_sub ?? "");
  const selected = approved.find((account) => account.viewer_sub === selectedSub) ?? approved[0] ?? null;
  const priceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const price of customPrices) map.set(`${price.viewer_sub}:${price.product_id}`, price.price_cents);
    return map;
  }, [customPrices]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  function draftKey(viewerSub: string, productId: number) {
    return `${viewerSub}:${productId}`;
  }

  function priceValue(viewerSub: string, productId: number) {
    const key = draftKey(viewerSub, productId);
    if (drafts[key] !== undefined) return drafts[key];
    const custom = priceMap.get(key);
    return custom === undefined ? "" : formatMoney(custom);
  }

  const emailCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const account of accounts) {
      const email = accountEmail(account);
      if (email) counts.set(email, (counts.get(email) ?? 0) + 1);
    }
    return counts;
  }, [accounts]);

  async function setStatus(viewerSub: string, status: "approved" | "denied") {
    const ok = await send("/api/admin/access", "PUT", { viewerSub, status });
    if (ok) setMessage(status === "approved" ? "Access approved." : "Access denied.");
  }

  async function savePrice(event: FormEvent, viewerSub: string, productId: number) {
    event.preventDefault();
    const ok = await send("/api/admin/prices", "PUT", {
      viewerSub,
      productId,
      price: priceValue(viewerSub, productId),
    });
    if (ok) {
      setDrafts((current) => {
        const next = { ...current };
        delete next[draftKey(viewerSub, productId)];
        return next;
      });
      setMessage("Customer price saved. A blank price uses the catalog price.");
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <section className="desk-panel !mt-0">
        <h2 className="card-title">Access requests</h2>
        <p className="mt-2 text-sm text-muted">Approve an account before that person can open the catalog or place an order.</p>
        {accounts.length === 0 ? (
          <p className="mt-3 text-muted">No access requests yet.</p>
        ) : (
          <ul className="desk-list mt-5">
            {accounts.map((account) => (
              <li key={account.id} className="desk-item">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-heading">{account.company || account.viewer_name || "Account"}</p>
                    <p className="text-sm text-muted">
                      {[account.contact_name, account.contact_email || account.viewer_email, account.contact_phone]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {account.note ? <p className="mt-1 text-sm">{account.note}</p> : null}
                    {account.viewer_sub.startsWith("customer:") ? (
                      <p className="mt-1 text-sm text-muted">Registered on the site with a password. The email is not verified.</p>
                    ) : null}
                    {(emailCounts.get(accountEmail(account)) ?? 0) > 1 ? (
                      <p className="mt-1 text-sm font-medium text-danger">
                        Another account lists this email. Confirm with the customer before approving.
                      </p>
                    ) : null}
                    <p className={`chip chip-${account.status} mt-3`}>{account.status}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-sm">
                    {account.status !== "approved" ? (
                      <button className="btn btn-sm" type="button" onClick={() => setStatus(account.viewer_sub, "approved")}>
                        Approve
                      </button>
                    ) : null}
                    {account.status !== "denied" ? (
                      <button className="btn btn-quiet btn-sm" type="button" onClick={() => setStatus(account.viewer_sub, "denied")}>
                        Deny
                      </button>
                    ) : null}
                  </div>
                </div>
                {account.viewer_sub.startsWith("customer:") ? <ResetLink viewerSub={account.viewer_sub} /> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="desk-panel !mt-0">
        <h2 className="card-title">Customer prices</h2>
        <p className="mt-2 text-sm text-muted">
          Set a price for one approved account. Leave a price blank to use the catalog price.
        </p>
        {approved.length === 0 ? (
          <p className="mt-3 text-muted">Approve an account before setting that customer’s prices.</p>
        ) : (
          <>
            <label className="field mt-5 max-w-md">
              Account
              <select
                className="input"
                value={selected?.viewer_sub ?? ""}
                onChange={(event) => setSelectedSub(event.target.value)}
              >
                {approved.map((account) => (
                  <option key={account.viewer_sub} value={account.viewer_sub}>
                    {account.company || account.contact_name || account.viewer_email || account.viewer_sub}
                  </option>
                ))}
              </select>
            </label>
            {selected ? (
              <div className="mt-4 overflow-x-auto">
                <table className="data-table price-table" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">Product</th>
                      <th role="columnheader">Catalog price</th>
                      <th role="columnheader">Customer price</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {products.map((product) => (
                      <tr key={product.id} role="row">
                        <td role="cell">
                          {product.name || "Untitled product"}
                          {product.sku ? <span className="text-muted"> · {product.sku}</span> : null}
                        </td>
                        <td role="cell" className="num">{product.price_cents === null ? "" : `$${formatMoney(product.price_cents)}`}</td>
                        <td role="cell">
                          <form className="flex items-center gap-2" onSubmit={(event) => savePrice(event, selected.viewer_sub, product.id)}>
                            <input
                              className="input input-sm num !w-28"
                              inputMode="decimal"
                              value={priceValue(selected.viewer_sub, product.id)}
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [draftKey(selected.viewer_sub, product.id)]: event.target.value,
                                }))
                              }
                              placeholder="Catalog"
                              aria-label={`Customer price for ${product.name || "untitled product"}`}
                            />
                            <button className="btn btn-quiet btn-sm !px-4" type="submit">
                              Save
                            </button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
