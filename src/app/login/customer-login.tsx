"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { PASSWORD_MAX } from "@/lib/validate";
import { AuthCard } from "../ui";

export function CustomerLogin() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/account/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error || "The login did not go through. Try again.");
        return;
      }
      router.replace("/catalog");
      router.refresh();
    } catch {
      setError("The login did not go through. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard>
      <h1 className="headline-sm">Log in</h1>
      <p className="mt-3 text-muted">See your pricing and place orders.</p>
      <form className="mt-7 grid gap-5" method="post" onSubmit={onSubmit}>
        <label className="field">
          Email
          <input className="input" name="email" type="email" autoComplete="username" maxLength={200} required />
        </label>
        <label className="field">
          Password
          <input className="input" name="password" type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} required />
        </label>
        {error ? (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="btn btn-block" type="submit" disabled={pending}>
          {pending ? "Logging in…" : "Log in"}
        </button>
      </form>
      <p className="mt-6 text-sm text-muted">
        No account yet?{" "}
        <Link className="text-link" href="/#register">
          Apply for an account
        </Link>
      </p>
      <p className="mt-2 text-sm text-muted">Forgot your password? Ask your Orbitrex contact for a reset link.</p>
    </AuthCard>
  );
}
