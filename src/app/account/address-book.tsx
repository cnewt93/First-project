"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MAX_ADDRESSES, type SavedAddress } from "@/lib/address-format";
import { AddressForm, AddressLines, sendAddress } from "../address-form";

const button = "btn btn-quiet btn-sm";

export function AddressBook({ addresses }: { addresses: SavedAddress[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function act(url: string, method: "POST" | "DELETE", done: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(url, { method });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error || "That change did not go through.");
        return;
      }
      setMessage(done);
      setConfirming(null);
      router.refresh();
    } catch {
      setError("That change did not go through. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function save(url: string, method: "POST" | "PUT", body: Record<string, string | boolean>, done: string) {
    setMessage("");
    const { error: problem } = await sendAddress(url, method, body);
    if (problem) return problem;
    setEditing(null);
    setMessage(done);
    router.refresh();
    return null;
  }

  return (
    <section className="desk-panel" aria-labelledby="addresses">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="addresses" className="card-title">
          Shipping addresses
        </h2>
        <p className="num text-[13px] text-muted">
          {addresses.length} of {MAX_ADDRESSES} saved
        </p>
      </div>
      <p className="mt-1 text-sm text-muted">
        The default address is chosen first in the order form. Each order keeps the address it was placed with.
      </p>

      {error ? (
        <p className="notice notice-error mt-4" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="notice notice-success mt-4" role="status">
          {message}
        </p>
      ) : null}

      {addresses.length === 0 && editing !== "new" ? <p className="mt-5 text-muted">No saved addresses yet.</p> : null}

      <ul className="desk-list mt-5 md:grid-cols-2">
        {addresses.map((address) => (
          <li key={address.id} className={`desk-item ${editing === address.id ? "md:col-span-2" : ""} ${address.is_default ? "!border-green-300 bg-green-50/40" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-heading">{address.label || "Address"}</h3>
              {address.is_default ? (
                <span className="chip chip-approved !px-2.5 !py-1">Default</span>
              ) : null}
            </div>
            {editing === address.id ? (
              <div className="mt-4">
                <AddressForm
                  initial={address}
                  submitLabel="Save changes"
                  offerDefault={false}
                  onCancel={() => setEditing(null)}
                  onSubmit={(body) => save(`/api/account/addresses/${address.id}`, "PUT", body, "Address updated.")}
                />
              </div>
            ) : (
              <>
                <div className="mt-2">
                  <AddressLines address={address} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className={button} type="button" disabled={busy} onClick={() => setEditing(address.id)}>
                    Edit
                  </button>
                  {address.is_default ? null : (
                    <button
                      className={button}
                      type="button"
                      disabled={busy}
                      onClick={() => act(`/api/account/addresses/${address.id}/default`, "POST", "Default address changed.")}
                    >
                      Make default
                    </button>
                  )}
                  {confirming === address.id ? (
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-heading">
                      <span>Delete this address?</span>
                      <button
                        className="btn btn-danger btn-sm"
                        type="button"
                        disabled={busy}
                        onClick={() => act(`/api/account/addresses/${address.id}`, "DELETE", "Address deleted.")}
                      >
                        Delete
                      </button>
                      <button className={button} type="button" disabled={busy} onClick={() => setConfirming(null)}>
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button className={button} type="button" disabled={busy} onClick={() => setConfirming(address.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
      </ul>

      {editing === "new" ? (
        <div className="desk-item mt-5 bg-gray-50">
          <h3 className="mb-4 font-semibold text-heading">New address</h3>
          <AddressForm
            submitLabel="Save address"
            offerDefault={addresses.length > 0}
            onCancel={() => setEditing(null)}
            onSubmit={(body) => save("/api/account/addresses", "POST", body, "Address added.")}
          />
        </div>
      ) : addresses.length < MAX_ADDRESSES ? (
        <button
          className="btn btn-sm mt-5"
          type="button"
          onClick={() => {
            setMessage("");
            setEditing("new");
          }}
        >
          Add address
        </button>
      ) : (
        <p className="mt-5 text-sm text-muted">Delete an address to add another.</p>
      )}
    </section>
  );
}
