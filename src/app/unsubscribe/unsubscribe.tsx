"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard } from "../ui";

type State = { on: boolean; recipient: string } | null;

export function Unsubscribe() {
  const [state, setState] = useState<State>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function choose(on: boolean) {
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/email/unsubscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: window.location.hash.slice(1), orderStatusEmails: on }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; recipient?: string };
      if (!response.ok) {
        setError(payload.error || "Your choice could not be saved. Try again.");
        return;
      }
      setState({ on, recipient: payload.recipient ?? "your address" });
    } catch {
      setError("Your choice could not be saved. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const problem = error ? (
    <p className="notice notice-error mt-5" role="alert">
      {error}
    </p>
  ) : null;

  if (state === null) {
    return (
      <AuthCard>
        <p className="eyebrow">Orbitrex Peptides Wholesale</p>
        <h1 className="headline-sm mt-2">Stop order status emails?</h1>
        <p className="mt-3 text-muted">
          You will no longer be emailed when an order is paid, shipped, cancelled or restored. Your orders and invoices are not affected.
        </p>
        {problem}
        <button className="btn btn-block mt-6" type="button" disabled={pending} onClick={() => choose(false)}>
          {pending ? "Saving…" : "Turn off order status emails"}
        </button>
        <Link className="btn btn-quiet btn-block mt-3" href="/">
          Keep getting them
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <p className="eyebrow">Orbitrex Peptides Wholesale</p>
      <h1 className="headline-sm mt-2">{state.on ? "Order status emails are on" : "Order status emails are off"}</h1>
      <p className="mt-3 text-muted" role="status">
        {state.on
          ? `We will email ${state.recipient} again when an order is paid, shipped, cancelled or restored.`
          : `We will not email ${state.recipient} about order status changes.`}
      </p>
      {problem}
      <button className="btn btn-quiet btn-block mt-6" type="button" disabled={pending} onClick={() => choose(!state.on)}>
        {pending ? "Saving…" : state.on ? "Turn them off" : "Turn back on"}
      </button>
      <p className="mt-5 text-sm text-muted">
        Customers with an account can also change this on the{" "}
        <Link className="text-link" href="/account">
          account page
        </Link>
        .
      </p>
    </AuthCard>
  );
}
