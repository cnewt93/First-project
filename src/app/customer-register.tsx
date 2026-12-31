"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/validate";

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
        setError(payload.error || "The application could not be sent. Try again.");
        return;
      }
      // The review notice replaces this form and sits at its top, above the button just used.
      document.getElementById("register")?.scrollIntoView();
      router.refresh();
    } catch {
      setError("The application could not be sent. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="form-card">
      <h2 className="headline-sm">Apply for an account</h2>
      <p className="mt-3 text-muted">
        Already have an account?{" "}
        <Link className="text-link" href="/login">
          Log in
        </Link>
      </p>
      <form className="mt-7 grid gap-5 sm:grid-cols-2" method="post" onSubmit={onSubmit}>
        <label className="field">
          Company
          <input className="input" name="company" autoComplete="organization" maxLength={200} required />
        </label>
        <label className="field">
          Contact
          <input className="input" name="contactName" autoComplete="name" maxLength={200} required />
        </label>
        <label className="field">
          Email
          <input className="input" name="email" type="email" autoComplete="username" maxLength={200} required />
        </label>
        <label className="field">
          Phone
          <input className="input" name="contactPhone" type="tel" autoComplete="tel" maxLength={40} required />
        </label>
        <label className="field">
          Password (at least {PASSWORD_MIN} characters)
          <input
            className="input"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            required
          />
        </label>
        <label className="field">
          Confirm password
          <input className="input" name="confirmPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} required />
        </label>
        <label className="field sm:col-span-2">
          Note (optional)
          <textarea className="input" name="note" maxLength={2000} />
        </label>
        {error ? (
          <p className="notice notice-error sm:col-span-2" role="alert">
            {error}
          </p>
        ) : null}
        <button className="btn sm:w-fit" type="submit" disabled={pending}>
          {pending ? "Sending…" : "Submit application"}
        </button>
      </form>
    </section>
  );
}
