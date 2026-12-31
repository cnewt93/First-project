"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/validate";

const field = "rounded-lg border border-line bg-paper px-3 py-2";

export function CustomerRegister() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const { confirmPassword, ...registration } = values;
    if (registration.password !== confirmPassword) {
      setError("The two passwords do not match.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/account/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(registration),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error || "The registration could not be sent. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("The registration could not be sent. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-6">
      <p className="text-sm text-muted">Registration</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">Create a wholesale account</h2>
      <p className="mt-2 max-w-2xl text-muted">
        Register the company and contact, and choose a password. The catalog opens after the wholesale operator approves the account.
      </p>
      <p className="mt-3 text-sm text-muted">
        Already registered?{" "}
        <Link className="text-ink underline" href="/login">
          Log in
        </Link>
      </p>
      <form className="mt-5 grid gap-3 sm:grid-cols-2" method="post" onSubmit={onSubmit}>
        <label className="grid gap-1 text-sm">
          Company
          <input className={field} name="company" autoComplete="organization" maxLength={200} required />
        </label>
        <label className="grid gap-1 text-sm">
          Contact
          <input className={field} name="contactName" autoComplete="name" maxLength={200} required />
        </label>
        <label className="grid gap-1 text-sm">
          Email
          <input className={field} name="email" type="email" autoComplete="username" maxLength={200} required />
        </label>
        <label className="grid gap-1 text-sm">
          Phone
          <input className={field} name="contactPhone" type="tel" autoComplete="tel" maxLength={40} required />
        </label>
        <label className="grid gap-1 text-sm">
          Password (at least {PASSWORD_MIN} characters)
          <input
            className={field}
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            required
          />
        </label>
        <label className="grid gap-1 text-sm">
          Confirm password
          <input className={field} name="confirmPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} required />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          Note (optional)
          <textarea className={`min-h-20 ${field}`} name="note" maxLength={2000} />
        </label>
        {error ? (
          <p className="text-sm text-red-800 sm:col-span-2" role="alert">
            {error}
          </p>
        ) : null}
        <button className="w-fit rounded-lg bg-accent px-4 py-2 text-accent-ink disabled:opacity-60" type="submit" disabled={pending}>
          {pending ? "Sending…" : "Register"}
        </button>
      </form>
    </section>
  );
}
