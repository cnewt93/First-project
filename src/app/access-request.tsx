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
        setError(payload.error || "The application could not be sent.");
        return;
      }
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="form-card">
      <h2 className="headline-sm">{status ? "Your application" : "Apply for an account"}</h2>
      {status ? null : <p className="mt-3 text-muted">Tell us about your company and who to contact.</p>}
      {viewerName ? (
        <p className="mt-3 text-sm text-muted">
          Signed in as {viewerName}
          {simulated ? " (simulated local viewer)" : ""}.
        </p>
      ) : null}
      {status === "pending" ? (
        <p className="notice notice-warn mt-5">
          We are reviewing your application. You can update your details below.
        </p>
      ) : null}
      {status === "denied" ? (
        <p className="notice notice-error mt-5">
          Your application was not approved. You can update your details and send it again.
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
            readOnly={emailLocked}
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
          Note (optional)
          <textarea
            className="input"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
          />
        </label>
        {error ? <p className="notice notice-error sm:col-span-2" role="alert">{error}</p> : null}
        <button className="btn sm:w-fit" type="submit" disabled={pending}>
          {status ? "Update application" : "Submit application"}
        </button>
      </form>
    </section>
  );
}
