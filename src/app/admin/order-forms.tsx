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
import type { Batch, CarrierId, Order, PaymentMethodId } from "@/lib/types";
import { formatMoney } from "@/lib/validate";
import { BatchFields, readDrafts, startDrafts } from "./batch-fields";
import { usd } from "./order-format";

const inputClass = "input input-sm";

function readCents(value: string): number | null {
  const text = value.replace(/[$,\s]/g, "");
  return /^\d{1,12}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
}

export function QuietBox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="mt-3 flex items-start gap-2 sm:col-span-2">
      <input className="mt-0.5 size-4 accent-green-600" type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      Don&apos;t email the customer
    </label>
  );
}

function FormButtons({ label, pending, onCancel }: { label: string; pending: boolean; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap gap-2 sm:col-span-2">
      <button className="btn btn-sm" type="submit" disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
      <button className="btn btn-quiet btn-sm" type="button" disabled={pending} onClick={onCancel}>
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
  const [quiet, setQuiet] = useState(false);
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
    const problem = await onSave({ method, paidOn, amountCents: cents, reference, paidInFull, notifyCustomer: !quiet }, paid);
    setPending(false);
    if (problem) setError(problem);
  }

  let outcome = "";
  if (cents !== null && due !== null) {
    if (cents < due) outcome = `Saves as partly paid, with ${usd(due - cents)} still owed.`;
    else outcome = cents > due ? `Saves as paid. This is ${usd(cents - due)} more than was due.` : "Saves as paid in full.";
  }

  return (
    <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={submit}>
      <label className="field">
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
      <label className="field">
        Date paid
        <input className={inputClass} type="date" value={paidOn} max={today} onChange={(event) => setPaidOn(event.target.value)} required />
      </label>
      <label className="field">
        {saved ? "Total received so far ($)" : "Amount received ($)"}
        <input className={inputClass} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} maxLength={20} required />
      </label>
      <label className="field">
        Reference (optional)
        <input className={inputClass} value={reference} onChange={(event) => setReference(event.target.value)} maxLength={REFERENCE_MAX} autoComplete="off" />
      </label>
      {total === null ? (
        <div className="sm:col-span-2">
          <p>A price on this order is not set, so the amount due is unknown.</p>
          <label className="mt-2 flex items-start gap-2">
            <input className="mt-0.5 size-4 accent-green-600" type="checkbox" checked={paidInFull} onChange={(event) => setPaidInFull(event.target.checked)} />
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
      <QuietBox checked={quiet} onChange={setQuiet} />
      {error ? <p className="text-danger sm:col-span-2" role="alert">{error}</p> : null}
      <FormButtons label="Save payment" pending={pending || busy} onCancel={onCancel} />
    </form>
  );
}

export function ShippingForm({
  order,
  batches,
  busy,
  onSave,
  onCancel,
}: {
  order: Order;
  batches: Batch[];
  busy: boolean;
  onSave: (body: unknown) => Promise<string | null>;
  onCancel: () => void;
}) {
  const { shipment } = order;
  const today = chicagoDate(new Date());
  const [carrier, setCarrier] = useState<CarrierId | "">(shipment?.carrier ?? "");
  const [shippedOn, setShippedOn] = useState(shipment?.shipped_on ?? today);
  const [tracking, setTracking] = useState(shipment?.tracking_numbers.join("\n") ?? "");
  const [drafts, setDrafts] = useState(() => startDrafts(order));
  const [quiet, setQuiet] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    // Batches are asked for once, when the order is marked shipped. After that they have their own form.
    const read = shipment ? { lines: [] } : readDrafts(order, batches, drafts);
    if ("error" in read) {
      setError(read.error);
      return;
    }
    setError("");
    setPending(true);
    const trackingNumbers = tracking.split(/[\n,;]+/).map((entry) => entry.trim()).filter(Boolean);
    const problem = await onSave({
      carrier,
      shippedOn,
      trackingNumbers,
      batches: read.lines.length > 0 ? read.lines : undefined,
      notifyCustomer: !quiet,
    });
    setPending(false);
    if (problem) setError(problem);
  }

  return (
    <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={submit}>
      <label className="field">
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
      <label className="field">
        Ship date
        <input className={inputClass} type="date" value={shippedOn} max={today} onChange={(event) => setShippedOn(event.target.value)} required />
      </label>
      <label className="field sm:col-span-2">
        Tracking numbers, one per line
        <textarea className={`min-h-20 ${inputClass}`} value={tracking} onChange={(event) => setTracking(event.target.value)} maxLength={2000} autoComplete="off" spellCheck={false} />
        <span className="font-normal text-muted">Leave blank if you do not have one yet. You can add it later.</span>
      </label>
      {shipment ? null : (
        <div className="grid min-w-0 gap-2 sm:col-span-2">
          <p className="font-semibold text-heading">Batch numbers and lid/crimp colors</p>
          <p className="text-muted">Optional. Leave a batch number blank to add it later.</p>
          <BatchFields
            order={order}
            batches={batches}
            drafts={drafts}
            onChange={(next) => {
              setDrafts(next);
              setError("");
            }}
          />
        </div>
      )}
      <QuietBox checked={quiet} onChange={setQuiet} />
      {error ? <p className="text-danger sm:col-span-2" role="alert">{error}</p> : null}
      <FormButtons label="Save shipping" pending={pending || busy} onCancel={onCancel} />
    </form>
  );
}
