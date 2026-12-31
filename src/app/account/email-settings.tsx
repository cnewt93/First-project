"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function EmailSettings({ email, on }: { email: string; on: boolean }) {
  const router = useRouter();
  const [checked, setChecked] = useState(on);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function change(next: boolean) {
    setMessage("");
    setError("");
    setChecked(next);
    setPending(true);
    try {
      const response = await fetch("/api/account/email-settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderStatusEmails: next }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setChecked(!next);
        setError(payload.error || "The setting could not be saved.");
        return;
      }
      setMessage(next ? "Order status emails are on." : "Order status emails are off.");
      router.refresh();
    } catch {
      setChecked(!next);
      setError("The setting could not be saved. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="desk-panel" aria-labelledby="email-settings">
      <h2 id="email-settings" className="card-title">
        Order status emails
      </h2>
      <label className="mt-4 flex items-start gap-3">
        <input
          className="mt-0.5 size-5 shrink-0 accent-green-600"
          type="checkbox"
          checked={checked}
          disabled={pending}
          onChange={(event) => change(event.target.checked)}
        />
        <span>
          <span className="block font-semibold text-heading">Email me when an order is paid, shipped, cancelled or restored</span>
          <span className="mt-1 block text-sm text-muted [overflow-wrap:anywhere]">
            {checked ? `Sent to ${email}.` : "Off. You can still see every order's status on this page."}
          </span>
        </span>
      </label>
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
    </section>
  );
}
