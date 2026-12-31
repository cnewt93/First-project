"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccessAccount } from "@/lib/access";

export function AccessRequest({
  account,
  viewerName,
  viewerEmail,
  simulated,
}: {
  account: AccessAccount | null;
  viewerName: string;
  viewerEmail: string;
  simulated: boolean;
}) {
  const router = useRouter();
  const [company, setCompany] = useState(account?.company ?? "");
  const [contactName, setContactName] = useState(account?.contact_name ?? viewerName);
  const [contactEmail, setContactEmail] = useState(account?.contact_email ?? viewerEmail);
  const [contactPhone, setContactPhone] = useState(account?.contact_phone ?? "");
  const [note, setNote] = useState(account?.note ?? "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const status = account?.status ?? null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ company, contactName, contactEmail, contactPhone, note }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error || "The access request could not be sent.");
        return;
      }
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="form-card">
      <p className="eyebrow">Registration</p>
      <h2 className="headline-sm mt-3">Register for wholesale access</h2>
      <p className="mt-2 max-w-2xl text-muted">
        Create the account by registering the company and contact. The catalog stays closed until the wholesale operator approves it.
      </p>
      {viewerName ? (
        <p className="mt-3 text-sm text-muted">
          Viewing as {viewerName}
          {simulated ? " (simulated local viewer)" : ""}.
        </p>
      ) : null}
      {status === "pending" ? (
        <p className="notice notice-warn mt-5">
          Your request is waiting for approval. You can update the details below.
        </p>
      ) : null}
      {status === "denied" ? (
        <p className="notice notice-error mt-5">
          This account was not approved. You can send the request again.
        </p>
      ) : null}
      <form className="mt-6 grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
        <label className="field">
          Company
          <input
            className="input"
            value={company}
            onChange={(event) => setCompany(event.target.value)}
            maxLength={200}
            required
          />
        </label>
        <label className="field">
          Contact
          <input
            className="input"
            value={contactName}
            onChange={(event) => setContactName(event.target.value)}
            maxLength={200}
            required
          />
        </label>
        <label className="field">
          Email
          <input
            className="input"
            type="email"
            value={contactEmail}
            onChange={(event) => setContactEmail(event.target.value)}
            maxLength={200}
          />
        </label>
        <label className="field">
          Phone
          <input
            className="input"
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
            maxLength={40}
          />
        </label>
        <label className="field sm:col-span-2">
          Note
          <textarea
            className="input"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
          />
        </label>
        {error ? <p className="notice notice-error sm:col-span-2" role="alert">{error}</p> : null}
        <button className="btn sm:w-fit" type="submit" disabled={pending}>
          {status ? "Update registration" : "Register"}
        </button>
      </form>
    </section>
  );
}
