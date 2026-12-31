"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function AccountProfile({
  company,
  email,
  contactName,
  contactPhone,
}: {
  company: string;
  email: string;
  contactName: string;
  contactPhone: string;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/account/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error || "The profile could not be saved.");
        return;
      }
      setMessage("Profile saved.");
      router.refresh();
    } catch {
      setError("The profile could not be saved. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="desk-panel" aria-labelledby="profile">
      <h2 id="profile" className="card-title">
        Profile
      </h2>
      <dl className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <dt className="meta-label">Company</dt>
          <dd className="mt-1 font-semibold text-heading [overflow-wrap:anywhere]">{company || "Not set"}</dd>
          <dd className="mt-1 text-[13px] text-muted">Your approval and prices belong to this company. Ask your Orbitrex contact to change it.</dd>
        </div>
        <div>
          <dt className="meta-label">Login email</dt>
          <dd className="mt-1 font-semibold text-heading [overflow-wrap:anywhere]">{email}</dd>
          <dd className="mt-1 text-[13px] text-muted">You log in with this email. It cannot be changed here.</dd>
        </div>
      </dl>
      <form className="mt-6 grid gap-4 border-t border-line pt-6" onSubmit={onSubmit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">
            Contact name
            <input className="input" name="contactName" defaultValue={contactName} maxLength={200} required autoComplete="name" />
          </label>
          <label className="field">
            Phone
            <input className="input" name="contactPhone" defaultValue={contactPhone} maxLength={40} required autoComplete="tel" />
          </label>
        </div>
        {error ? (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="notice notice-success" role="status">
            {message}
          </p>
        ) : null}
        <button className="btn btn-sm w-fit" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </button>
      </form>
    </section>
  );
}
