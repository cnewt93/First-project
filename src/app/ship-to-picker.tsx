"use client";

import { useState } from "react";
import { addressSummary, MAX_ADDRESSES, type SavedAddress } from "@/lib/address-format";
import { AddressForm, AddressLines, sendAddress } from "./address-form";

// Ship-to choice in the order form: a saved address, the default one first, or a new one
// saved to the account on the spot.
export function ShipToPicker({
  initial,
  value,
  onChange,
}: {
  initial: SavedAddress[];
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  const [addresses, setAddresses] = useState(initial);
  const [adding, setAdding] = useState(initial.length === 0);

  return (
    <fieldset className="grid min-w-0 gap-3 border-t border-line pt-4">
      <legend className="float-left mb-1 w-full text-[13px] font-medium text-heading">Ship to</legend>
      {addresses.length > 0 ? (
        <div className="grid gap-2">
          {addresses.map((address) => (
            <label
              key={address.id}
              className={`flex cursor-pointer gap-3 rounded-[10px] border bg-white px-3.5 py-3 transition-colors ${
                value === address.id ? "border-green-500 bg-green-50 shadow-[inset_3px_0_0_var(--color-green-500)]" : "border-line hover:border-green-300"
              }`}
            >
              <input
                type="radio"
                name="shipToAddressId"
                className="mt-1 size-4 shrink-0 accent-green-600"
                checked={value === address.id}
                onChange={() => onChange(address.id)}
                aria-label={`${address.label || address.recipient}: ${addressSummary(address)}`}
              />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-heading">
                  {address.label || "Address"}
                  {address.is_default ? <span className="chip chip-approved !px-2 !py-0.5 !text-[10px]">Default</span> : null}
                </span>
                <AddressLines address={address} />
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">Add a shipping address for this order. It is saved to your account.</p>
      )}
      {adding ? (
        <AddressForm
          nested
          submitLabel="Save address"
          offerDefault={addresses.length > 0}
          onCancel={addresses.length > 0 ? () => setAdding(false) : undefined}
          onSubmit={async (body) => {
            const { error, address } = await sendAddress("/api/account/addresses", "POST", body);
            if (error || !address) return error ?? "The address could not be saved.";
            setAddresses((current) => [
              ...current.map((entry) => (address.is_default ? { ...entry, is_default: false } : entry)),
              address,
            ]);
            onChange(address.id);
            setAdding(false);
            return null;
          }}
        />
      ) : addresses.length < MAX_ADDRESSES ? (
        <button className="btn btn-quiet btn-sm w-fit" type="button" onClick={() => setAdding(true)}>
          Add a new address
        </button>
      ) : (
        <p className="text-sm text-muted">You have {MAX_ADDRESSES} saved addresses. Remove one on your account page to add another.</p>
      )}
    </fieldset>
  );
}
