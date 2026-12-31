"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { PASSWORD_MAX } from "@/lib/validate";

const field = "rounded-lg border border-line bg-paper px-3 py-2";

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
    <section className="mx-auto max-w-md rounded-2xl border border-line bg-card p-6">
      <p className="text-sm text-muted">Customer account</p>
      <h1 className="mt-1 text-2xl font-semibold">Log in</h1>
      <p className="mt-3 text-muted">Use the email and password from your wholesale registration.</p>
      <form className="mt-5 grid gap-3" method="post" onSubmit={onSubmit}>
        <label className="grid gap-1 text-sm">
          Email
          <input className={field} name="email" type="email" autoComplete="username" maxLength={200} required />
        </label>
        <label className="grid gap-1 text-sm">
          Password
          <input className={field} name="password" type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} required />
        </label>
        {error ? (
          <p className="text-sm text-red-800" role="alert">
            {error}
          </p>
        ) : null}
        <button className="w-fit rounded-lg bg-accent px-4 py-2 text-accent-ink disabled:opacity-60" type="submit" disabled={pending}>
          {pending ? "Logging in…" : "Log in"}
        </button>
      </form>
      <p className="mt-5 text-sm text-muted">
        New here?{" "}
        <Link className="text-ink underline" href="/#register">
          Register for access
        </Link>
      </p>
      <p className="mt-2 text-sm text-muted">Forgot your password? Ask your Orbitrex contact for a reset link.</p>
    </section>
  );
}
