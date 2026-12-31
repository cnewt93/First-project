"use client";

import { FormEvent, useRef, useState } from "react";
import { ADDRESS_FIELDS, shipToLines, type SavedAddress, type ShipTo } from "@/lib/address-format";

const WIDE = new Set(["line1", "line2", "delivery_notes"]);

export type AddressBody = Record<string, string | boolean>;

// Sends the address and returns the server's error, or null when it was saved.
export async function sendAddress(url: string, method: "POST" | "PUT", body: AddressBody) {
  try {
    const response = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string; address?: SavedAddress };
    if (!response.ok) return { error: payload.error || "The address could not be saved.", address: null };
    return { error: null, address: payload.address ?? null };
  } catch {
    return { error: "The address could not be saved. Check your connection and try again.", address: null };
  }
}

export function AddressForm({
  initial,
  submitLabel,
  offerDefault,
  nested = false,
  onSubmit,
  onCancel,
}: {
  initial?: ShipTo;
  submitLabel: string;
  offerDefault: boolean;
  // Inside another form, such as the order form, where a form element is not allowed.
  nested?: boolean;
  onSubmit: (body: AddressBody) => Promise<string | null>;
  onCancel?: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const inputSize = nested ? "input-sm" : "";

  async function save(scope: HTMLElement) {
    const missing = Array.from(scope.querySelectorAll<HTMLInputElement>("input[required]")).find((input) => !input.checkValidity());
    if (missing) {
      missing.reportValidity();
      return;
    }
    const body: AddressBody = {};
    for (const entry of ADDRESS_FIELDS) {
      const input = scope.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${entry.body}"]`);
      body[entry.body] = input?.value ?? "";
    }
    const makeDefault = scope.querySelector<HTMLInputElement>('[name="isDefault"]');
    if (makeDefault) body.isDefault = makeDefault.checked;
    setError("");
    setPending(true);
    try {
      const problem = await onSubmit(body);
      if (problem) setError(problem);
    } finally {
      setPending(false);
    }
  }

  const content = (
    <>
      <div className={`grid sm:grid-cols-2 ${nested ? "gap-3" : "gap-4"}`}>
        {ADDRESS_FIELDS.map((entry) => {
          const value = initial ? (initial[entry.key] ?? "") : entry.key === "country" ? "United States" : "";
          const label = (
            <>
              {entry.label}
              {entry.required ? "" : <span className="font-normal text-muted"> (optional)</span>}
            </>
          );
          return (
            <label key={entry.key} className={`field ${WIDE.has(entry.key) ? "sm:col-span-2" : ""}`}>
              <span>{label}</span>
              {entry.key === "delivery_notes" ? (
                <textarea className={`input ${inputSize} !min-h-20`} name={entry.body} defaultValue={value} maxLength={entry.max} />
              ) : (
                <input
                  className={`input ${inputSize}`}
                  name={entry.body}
                  defaultValue={value}
                  maxLength={entry.max}
                  required={entry.required}
                  placeholder={entry.key === "label" ? "Warehouse, Office…" : undefined}
                  autoComplete={AUTOCOMPLETE[entry.key]}
                />
              )}
            </label>
          );
        })}
      </div>
      {offerDefault ? (
        <label className="flex items-center gap-2 text-sm font-medium text-heading">
          <input className="size-4 accent-green-600" type="checkbox" name="isDefault" />
          Make this the default shipping address
        </label>
      ) : null}
      {error ? (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-sm"
          type={nested ? "button" : "submit"}
          disabled={pending}
          onClick={nested ? () => group.current && save(group.current) : undefined}
        >
          {pending ? "Saving…" : submitLabel}
        </button>
        {onCancel ? (
          <button className="btn btn-quiet btn-sm" type="button" onClick={onCancel} disabled={pending}>
            Cancel
          </button>
        ) : null}
      </div>
    </>
  );

  if (nested) {
    return (
      <div
        ref={group}
        role="group"
        aria-label="New shipping address"
        className="grid gap-4"
        onKeyDown={(event) => {
          // Enter in these fields would otherwise submit the order around them.
          if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            if (group.current) void save(group.current);
          }
        }}
      >
        {content}
      </div>
    );
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void save(event.currentTarget);
      }}
    >
      {content}
    </form>
  );
}

const AUTOCOMPLETE: Partial<Record<keyof ShipTo, string>> = {
  recipient: "shipping name",
  company: "shipping organization",
  line1: "shipping address-line1",
  line2: "shipping address-line2",
  city: "shipping address-level2",
  region: "shipping address-level1",
  postal_code: "shipping postal-code",
  country: "shipping country-name",
  phone: "shipping tel",
};

export function AddressLines({ address }: { address: ShipTo }) {
  return (
    <div className="text-sm leading-relaxed [overflow-wrap:anywhere]">
      {shipToLines(address).map((line, index) => (
        <p key={index} className={index === 0 ? "font-semibold text-heading" : undefined}>
          {line}
        </p>
      ))}
      {address.delivery_notes ? (
        <p className="mt-1 whitespace-pre-wrap text-muted">Delivery notes: {address.delivery_notes}</p>
      ) : null}
    </div>
  );
}
