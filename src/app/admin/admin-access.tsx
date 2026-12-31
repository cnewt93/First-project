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
    <div className="space-y-6">
      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Access requests</h2>
        <p className="mt-2 text-sm text-muted">Approve an account before that person can open the catalog or place an order.</p>
        {accounts.length === 0 ? (
          <p className="mt-3 text-muted">No access requests yet.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {accounts.map((account) => (
              <li key={account.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{account.company || account.viewer_name || "Account"}</p>
                    <p className="text-sm text-muted">
                      {[account.contact_name, account.contact_email || account.viewer_email, account.contact_phone]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {account.note ? <p className="mt-1 text-sm">{account.note}</p> : null}
                    <p className="mt-1 text-sm text-muted">Status: {account.status}</p>
                    {account.viewer_sub.startsWith("customer:") ? (
                      <p className="mt-1 text-sm text-muted">Registered on the site with a password. The email is not verified.</p>
                    ) : null}
                    {(emailCounts.get(accountEmail(account)) ?? 0) > 1 ? (
                      <p className="mt-1 text-sm text-red-800">
                        Another account lists this email. Confirm with the customer before approving.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2 text-sm">
                    {account.status !== "approved" ? (
                      <button className="rounded-lg bg-accent px-3 py-2 text-accent-ink" type="button" onClick={() => setStatus(account.viewer_sub, "approved")}>
                        Approve
                      </button>
                    ) : null}
                    {account.status !== "denied" ? (
                      <button className="rounded-lg border border-line px-3 py-2" type="button" onClick={() => setStatus(account.viewer_sub, "denied")}>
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

      <section className="rounded-2xl border border-line bg-card p-5">
        <h2 className="text-xl font-semibold">Customer prices</h2>
        <p className="mt-2 text-sm text-muted">
          Set a price for one approved account. Leave a price blank to use the catalog price.
        </p>
        {approved.length === 0 ? (
          <p className="mt-3 text-muted">Approve an account before setting that customer’s prices.</p>
        ) : (
          <>
            <label className="mt-4 grid max-w-md gap-1 text-sm">
              Account
              <select
                className="rounded-lg border border-line bg-paper px-3 py-2"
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
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-muted">
                      <th className="py-2 pr-3 font-medium">Product</th>
                      <th className="py-2 pr-3 font-medium">Catalog price</th>
                      <th className="py-2 font-medium">Customer price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((product) => (
                      <tr key={product.id} className="border-b border-line/70">
                        <td className="py-2 pr-3">
                          {product.name || "Untitled product"}
                          {product.sku ? <span className="text-muted"> · {product.sku}</span> : null}
                        </td>
                        <td className="py-2 pr-3">{product.price_cents === null ? "" : `$${formatMoney(product.price_cents)}`}</td>
                        <td className="py-2">
                          <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => savePrice(event, selected.viewer_sub, product.id)}>
                            <input
                              className="w-28 rounded-lg border border-line bg-paper px-2 py-1"
                              inputMode="decimal"
                              value={priceValue(selected.viewer_sub, product.id)}
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [draftKey(selected.viewer_sub, product.id)]: event.target.value,
                                }))
                              }
                              placeholder="Catalog"
                            />
                            <button className="rounded-lg border border-line px-2 py-1" type="submit">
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
