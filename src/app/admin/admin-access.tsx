"use client";

import Link from "next/link";
import type { AccessAccount } from "@/lib/access";

export function AdminAccess({
  accounts,
  send,
  setMessage,
  onSetPrices,
}: {
  accounts: AccessAccount[];
  send: (url: string, method: string, body?: unknown) => Promise<boolean>;
  setMessage: (message: string) => void;
  onSetPrices: (accountId: number) => void;
}) {
  async function setStatus(viewerSub: string, status: "approved" | "denied") {
    const ok = await send("/api/admin/access", "PUT", { viewerSub, status });
    if (ok) setMessage(status === "approved" ? "Access approved." : "Access denied.");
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
                  </div>
                  <div className="flex flex-wrap gap-2 text-sm">
                    {account.status !== "approved" ? (
                      <button className="rounded-lg bg-accent px-3 py-2 text-accent-ink" type="button" onClick={() => setStatus(account.viewer_sub, "approved")}>
                        Approve
                      </button>
                    ) : null}
                    {account.status === "approved" ? (
                      <Link
                        className="rounded-lg border border-line px-3 py-2"
                        href={`/admin?customer=${account.id}#prices`}
                        prefetch={false}
                        onNavigate={(event) => {
                          event.preventDefault();
                          onSetPrices(account.id);
                        }}
                      >
                        Set prices
                      </Link>
                    ) : null}
                    {account.status !== "denied" ? (
                      <button className="rounded-lg border border-line px-3 py-2" type="button" onClick={() => setStatus(account.viewer_sub, "denied")}>
                        Deny
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
