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

const inputClass = "rounded-lg border border-line bg-paper px-3 py-2";

export function WireDetailsReminder({ saved, onOpen }: { saved: PaymentSettings; onOpen?: () => void }) {
  if (hasWireDetails(saved.wire)) return null;
  return (
    <div className="mt-4 rounded-xl border border-amber-700/40 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <p className="font-semibold">Wire details are missing</p>
      <p className="mt-1">Invoices leave out wire transfer until at least one wire field is saved.</p>
      {onOpen ? (
        <button className="mt-2 font-medium underline" type="button" onClick={onOpen}>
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
    <section className="rounded-2xl border border-line bg-card p-5">
      <h2 className="text-xl font-semibold">Payment details</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        These appear on every invoice, including invoices for existing orders, and in the customer’s order confirmation. Cryptocurrency (save 5%) is always listed.
      </p>
      <form className="mt-5 grid gap-6" onSubmit={onSubmit}>
        <fieldset>
          <legend className="font-semibold">Wire transfer</legend>
          <p className="mt-1 text-sm text-muted">Every field is optional. Blank fields stay off the invoice.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {WIRE_FIELDS.map((field) => (
              <label
                key={field.key}
                className={`grid content-start gap-1 text-sm ${field.key === "reference" ? "sm:col-span-2" : ""}`}
              >
                {field.label}
                {field.multiline ? (
                  <textarea
                    className={`min-h-20 ${inputClass}`}
                    value={draft.wire[field.key]}
                    onChange={(event) =>
                      edit({ ...draft, wire: { ...draft.wire, [field.key]: event.target.value } })
                    }
                    maxLength={field.maxLength}
                  />
                ) : (
                  <input
                    className={inputClass}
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
        <label className="grid gap-1 text-sm">
          {ADDITIONAL_INSTRUCTIONS_LABEL}
          <textarea
            className={`min-h-24 ${inputClass}`}
            value={draft.additionalInstructions}
            onChange={(event) => edit({ ...draft, additionalInstructions: event.target.value })}
            maxLength={ADDITIONAL_INSTRUCTIONS_MAX}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="rounded-lg bg-accent px-4 py-2 text-accent-ink disabled:opacity-60"
            type="submit"
            disabled={pending}
          >
            {pending ? "Saving…" : "Save payment details"}
          </button>
          {result ? (
            <p className={`text-sm ${result.ok ? "text-accent" : "text-red-800"}`} role="status">
              {result.text}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
