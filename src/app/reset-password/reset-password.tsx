"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/validate";

const field = "rounded-lg border border-line bg-paper px-3 py-2";

export function ResetPassword() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const values = new FormData(event.currentTarget);
    const password = values.get("password");
    if (password !== values.get("confirmPassword")) {
      setError("The two passwords do not match.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/account/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: window.location.hash.slice(1), password }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error || "The password could not be changed. Try again.");
        return;
      }
      setDone(true);
    } catch {
      setError("The password could not be changed. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-line bg-card p-6">
      <p className="text-sm text-muted">Customer account</p>
      <h1 className="mt-1 text-2xl font-semibold">Choose a new password</h1>
      {done ? (
        <>
          <p className="mt-3 text-muted">Your password was changed, and every device was logged out.</p>
          <Link className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 text-sm text-accent-ink" href="/login">
            Log in
          </Link>
        </>
      ) : (
        <form className="mt-5 grid gap-3" method="post" onSubmit={onSubmit}>
          <label className="grid gap-1 text-sm">
            New password (at least {PASSWORD_MIN} characters)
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
            Confirm new password
            <input className={field} name="confirmPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} required />
          </label>
          {error ? (
            <p className="text-sm text-red-800" role="alert">
              {error}
            </p>
          ) : null}
          <button className="w-fit rounded-lg bg-accent px-4 py-2 text-accent-ink disabled:opacity-60" type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save password"}
          </button>
        </form>
      )}
    </section>
  );
}
