"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import {
  ADDITIONAL_INSTRUCTIONS_LABEL,
  ADDITIONAL_INSTRUCTIONS_MAX,
  WIRE_FIELDS,
  hasWireDetails,
  type PaymentSettings,
} from "@/lib/payment-methods";

export function WireDetailsReminder({ saved, onOpen }: { saved: PaymentSettings; onOpen?: () => void }) {
  if (hasWireDetails(saved.wire)) return null;
  return (
    <div className="notice notice-warn mt-5">
      <p className="font-semibold">Wire details are missing</p>
      <p className="mt-1">Invoices leave out wire transfer until at least one wire field is saved.</p>
      {onOpen ? (
        <button className="mt-2 font-medium underline underline-offset-3" type="button" onClick={onOpen}>
          Add wire details
        </button>
      ) : null}
    </div>
  );
}

export function PaymentSettingsForm({
  draft,
  onChange,
}: {
  draft: PaymentSettings;
  onChange: (draft: PaymentSettings) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  function edit(next: PaymentSettings) {
    setResult(null);
    onChange(next);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/admin/payment", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wire: draft.wire, paymentDetails: draft.additionalInstructions }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setResult({ ok: false, text: payload.error || "The payment details could not be saved." });
        return;
      }
      setResult({ ok: true, text: "Payment details saved. Every invoice now shows them." });
      router.refresh();
    } catch {
      setResult({ ok: false, text: "The payment details could not be saved. Check the connection and try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="desk-panel">
      <h2 className="card-title">Payment details</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        These appear on every invoice, including invoices for existing orders, and in the customer’s order confirmation. Cryptocurrency (save 5%) is always listed.
      </p>
      <form className="mt-5 grid gap-6" onSubmit={onSubmit}>
        <fieldset>
          <legend className="font-semibold text-heading">Wire transfer</legend>
          <p className="mt-1 text-sm text-muted">Every field is optional. Blank fields stay off the invoice.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {WIRE_FIELDS.map((field) => (
              <label
                key={field.key}
                className={field.key === "reference" ? "field sm:col-span-2" : "field"}
              >
                {field.label}
                {field.multiline ? (
                  <textarea
                    className="input"
                    value={draft.wire[field.key]}
                    onChange={(event) =>
                      edit({ ...draft, wire: { ...draft.wire, [field.key]: event.target.value } })
                    }
                    maxLength={field.maxLength}
                  />
                ) : (
                  <input
                    className="input"
                    value={draft.wire[field.key]}
                    onChange={(event) =>
                      edit({ ...draft, wire: { ...draft.wire, [field.key]: event.target.value } })
                    }
                    maxLength={field.maxLength}
                    autoComplete="off"
                    spellCheck={false}
                  />
                )}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field">
          {ADDITIONAL_INSTRUCTIONS_LABEL}
          <textarea
            className="input"
            value={draft.additionalInstructions}
            onChange={(event) => edit({ ...draft, additionalInstructions: event.target.value })}
            maxLength={ADDITIONAL_INSTRUCTIONS_MAX}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn"
            type="submit"
            disabled={pending}
          >
            {pending ? "Saving…" : "Save payment details"}
          </button>
          {result ? (
            <p className={`notice ${result.ok ? "notice-success" : "notice-error"}`} role="status">
              {result.text}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
