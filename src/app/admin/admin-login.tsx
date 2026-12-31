"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(payload.error || "Email or password is incorrect.");
      return;
    }
    router.replace("/admin");
    router.refresh();
  }

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-line bg-card p-6">
      <p className="text-sm text-muted">Operator access</p>
      <h1 className="mt-1 text-2xl font-semibold">Admin login</h1>
      <p className="mt-3 text-muted">Sign in with the wholesale operator email and password.</p>
      <form className="mt-5 grid gap-3" method="post" onSubmit={submit}>
        <label className="grid gap-1 text-sm">
          Email
          <input
            className="rounded-lg border border-line bg-paper px-3 py-2"
            type="email"
            name="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </label>
        <label className="grid gap-1 text-sm">
          Password
          <input
            className="rounded-lg border border-line bg-paper px-3 py-2"
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error ? <p className="text-sm text-red-800">{error}</p> : null}
        <button className="w-fit rounded-lg bg-accent px-4 py-2 text-accent-ink" type="submit" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </section>
  );
}
