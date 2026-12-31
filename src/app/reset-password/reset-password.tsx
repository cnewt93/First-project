"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/validate";
import { AuthCard } from "../ui";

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
    <AuthCard>
      <h1 className="headline-sm">Choose a new password</h1>
      {done ? (
        <>
          <p className="mt-3 text-muted" role="status">Your password was changed, and every device was logged out.</p>
          <Link className="btn btn-block mt-6" href="/login">
            Log in
          </Link>
        </>
      ) : (
        <form className="mt-7 grid gap-5" method="post" onSubmit={onSubmit}>
          <label className="field">
            New password (at least {PASSWORD_MIN} characters)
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
            Confirm new password
            <input className="input" name="confirmPassword" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} required />
          </label>
          {error ? (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="btn btn-block" type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save password"}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
