"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccessAccount } from "@/lib/access";

export function AccessRequest({
  account,
  viewerName,
  viewerEmail,
  simulated,
  emailLocked,
}: {
  account: AccessAccount | null;
  viewerName: string;
  viewerEmail: string;
  simulated: boolean;
  emailLocked: boolean;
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
    <section className="rounded-2xl border border-line bg-card p-6">
      <p className="text-sm text-muted">Registration</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">{status ? "Your wholesale registration" : "Register for wholesale access"}</h2>
      <p className="mt-2 max-w-2xl text-muted">
        {status ? "" : "Create the account by registering the company and contact. "}The catalog stays closed until the wholesale operator approves it.
      </p>
      {viewerName ? (
        <p className="mt-3 text-sm text-muted">
          Viewing as {viewerName}
          {simulated ? " (simulated local viewer)" : ""}.
        </p>
      ) : null}
      {status === "pending" ? (
        <p className="mt-4 rounded-xl border border-line bg-paper px-4 py-3 text-sm">
          Your request is waiting for approval. You can update the details below.
        </p>
      ) : null}
      {status === "denied" ? (
        <p className="mt-4 rounded-xl border border-line bg-paper px-4 py-3 text-sm">
          This account was not approved. You can send the request again.
        </p>
      ) : null}
      <form className="mt-5 grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
        <label className="grid gap-1 text-sm">
          Company
          <input
            className="rounded-lg border border-line bg-paper px-3 py-2"
            value={company}
            onChange={(event) => setCompany(event.target.value)}
            maxLength={200}
            required
          />
        </label>
        <label className="grid gap-1 text-sm">
          Contact
          <input
            className="rounded-lg border border-line bg-paper px-3 py-2"
            value={contactName}
            onChange={(event) => setContactName(event.target.value)}
            maxLength={200}
            required
          />
        </label>
        <label className="grid gap-1 text-sm">
          Email
          <input
            className="rounded-lg border border-line bg-paper px-3 py-2"
            type="email"
            value={contactEmail}
            onChange={(event) => setContactEmail(event.target.value)}
            readOnly={emailLocked}
            maxLength={200}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Phone
          <input
            className="rounded-lg border border-line bg-paper px-3 py-2"
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
            maxLength={40}
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          Note
          <textarea
            className="min-h-20 rounded-lg border border-line bg-paper px-3 py-2"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
          />
        </label>
        {error ? <p className="text-sm text-red-800 sm:col-span-2">{error}</p> : null}
        <button className="w-fit rounded-lg bg-accent px-4 py-2 text-accent-ink" type="submit" disabled={pending}>
          {status ? "Update registration" : "Register"}
        </button>
      </form>
    </section>
  );
}
