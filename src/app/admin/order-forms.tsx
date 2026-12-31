"use client";

import { FormEvent, useState } from "react";
import {
  CARRIERS,
  PAYMENT_METHODS,
  REFERENCE_MAX,
  chicagoDate,
  dueCents,
  orderTotalCents,
} from "@/lib/order-status";
import type { CarrierId, Order, OrderShipment, PaymentMethodId } from "@/lib/types";
import { formatMoney } from "@/lib/validate";
import { usd } from "./order-format";

const inputClass = "w-full min-w-0 rounded-lg border border-line bg-paper px-3 py-2";

function readCents(value: string): number | null {
  const text = value.replace(/[$,\s]/g, "");
  return /^\d{1,12}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
}

function FormButtons({ label, pending, onCancel }: { label: string; pending: boolean; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap gap-2 sm:col-span-2">
      <button className="rounded-lg bg-accent px-3 py-2 text-accent-ink disabled:opacity-60" type="submit" disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
      <button className="rounded-lg border border-line px-3 py-2" type="button" disabled={pending} onClick={onCancel}>
        Close without saving
      </button>
    </div>
  );
}

export function PaymentForm({
  order,
  busy,
  onSave,
  onCancel,
}: {
  order: Order;
  busy: boolean;
  onSave: (body: unknown, paid: boolean) => Promise<string | null>;
  onCancel: () => void;
}) {
  const saved = order.payment;
  const total = orderTotalCents(order);
  const today = chicagoDate(new Date());
  const [method, setMethod] = useState<PaymentMethodId | "">(saved?.method ?? "");
  const [paidOn, setPaidOn] = useState(saved?.paid_on ?? today);
  const [amount, setAmount] = useState(formatMoney(saved?.amount_cents ?? total));
  const [reference, setReference] = useState(saved?.reference ?? "");
  const [paidInFull, setPaidInFull] = useState(saved ? saved.due_cents !== null : false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const due = total === null ? null : dueCents(total, method || "other");
  const cents = readCents(amount);
  const crypto = PAYMENT_METHODS.some((entry) => entry.id === method && entry.crypto);
  const paid = due === null ? paidInFull : cents !== null && cents >= due;

  function chooseMethod(next: PaymentMethodId) {
    // Keep an amount the owner typed. Only the suggested amount follows the method.
    if (total !== null && (amount.trim() === "" || cents === due)) setAmount(formatMoney(dueCents(total, next)));
    setMethod(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (cents === null) {
      setError("Enter the amount received, such as 1250.00.");
      return;
    }
    setError("");
    setPending(true);
    const problem = await onSave({ method, paidOn, amountCents: cents, reference, paidInFull }, paid);
    setPending(false);
    if (problem) setError(problem);
  }

  let outcome = "";
  if (cents !== null && due !== null) {
    if (cents < due) outcome = `Saves as partly paid, with ${usd(due - cents)} still owed.`;
    else outcome = cents > due ? `Saves as paid. This is ${usd(cents - due)} more than was due.` : "Saves as paid in full.";
  }

  return (
    <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={submit}>
      <label className="grid content-start gap-1">
        Paid by
        <select className={inputClass} value={method} onChange={(event) => chooseMethod(event.target.value as PaymentMethodId)} required>
          <option value="" disabled>
            Choose a method
          </option>
          {PAYMENT_METHODS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid content-start gap-1">
        Date paid
        <input className={inputClass} type="date" value={paidOn} max={today} onChange={(event) => setPaidOn(event.target.value)} required />
      </label>
      <label className="grid content-start gap-1">
        {saved ? "Total received so far ($)" : "Amount received ($)"}
        <input className={inputClass} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} maxLength={20} required />
      </label>
      <label className="grid content-start gap-1">
        Reference (optional)
        <input className={inputClass} value={reference} onChange={(event) => setReference(event.target.value)} maxLength={REFERENCE_MAX} autoComplete="off" />
      </label>
      {total === null ? (
        <div className="sm:col-span-2">
          <p>A price on this order is not set, so the amount due is unknown.</p>
          <label className="mt-2 flex items-start gap-2">
            <input className="mt-1" type="checkbox" checked={paidInFull} onChange={(event) => setPaidInFull(event.target.checked)} />
            This payment covers the whole order
          </label>
        </div>
      ) : null}
      {crypto && total !== null && due !== null ? (
        <p className="sm:col-span-2">
          Crypto takes 5% off: {usd(total)} becomes {usd(due)}.
        </p>
      ) : null}
      {method && outcome ? <p className="font-medium sm:col-span-2" aria-live="polite">{outcome}</p> : null}
      {error ? <p className="text-red-800 sm:col-span-2" role="alert">{error}</p> : null}
      <FormButtons label="Save payment" pending={pending || busy} onCancel={onCancel} />
    </form>
  );
}

export function ShippingForm({
  shipment,
  busy,
  onSave,
  onCancel,
}: {
  shipment: OrderShipment | null;
  busy: boolean;
  onSave: (body: unknown) => Promise<string | null>;
  onCancel: () => void;
}) {
  const today = chicagoDate(new Date());
  const [carrier, setCarrier] = useState<CarrierId | "">(shipment?.carrier ?? "");
  const [shippedOn, setShippedOn] = useState(shipment?.shipped_on ?? today);
  const [tracking, setTracking] = useState(shipment?.tracking_numbers.join("\n") ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    const trackingNumbers = tracking.split(/[\n,;]+/).map((entry) => entry.trim()).filter(Boolean);
    const problem = await onSave({ carrier, shippedOn, trackingNumbers });
    setPending(false);
    if (problem) setError(problem);
  }

  return (
    <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={submit}>
      <label className="grid content-start gap-1">
        Carrier
        <select className={inputClass} value={carrier} onChange={(event) => setCarrier(event.target.value as CarrierId)} required>
          <option value="" disabled>
            Choose a carrier
          </option>
          {CARRIERS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid content-start gap-1">
        Ship date
        <input className={inputClass} type="date" value={shippedOn} max={today} onChange={(event) => setShippedOn(event.target.value)} required />
      </label>
      <label className="grid gap-1 sm:col-span-2">
        Tracking numbers, one per line
        <textarea className={`min-h-20 ${inputClass}`} value={tracking} onChange={(event) => setTracking(event.target.value)} maxLength={2000} autoComplete="off" spellCheck={false} />
        <span className="text-muted">Leave blank if you do not have one yet. You can add it later.</span>
      </label>
      {error ? <p className="text-red-800 sm:col-span-2" role="alert">{error}</p> : null}
      <FormButtons label="Save shipping" pending={pending || busy} onCancel={onCancel} />
    </form>
  );
}
