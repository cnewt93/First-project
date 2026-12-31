"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthPanel, Eyebrow } from "../ui";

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
    <div className="container-page page-section">
      <AuthPanel
        aside={
          <>
            <Eyebrow>Orbitrex wholesale desk</Eyebrow>
            <p className="headline-sm mt-5 text-white">
              Approve accounts. Set prices. Review <span className="accent">orders</span>.
            </p>
            <p className="lede mt-4 max-w-md !text-base">This page is locked to the wholesale operator.</p>
          </>
        }
      >
        <Eyebrow>Operator access</Eyebrow>
        <h1 className="headline-sm mt-3">Admin login</h1>
        <p className="mt-3 text-muted">Sign in with the wholesale operator email and password.</p>
        <form className="mt-7 grid gap-5" onSubmit={submit}>
          <label className="field">
            Email
            <input
              className="input"
              type="email"
              name="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="field">
            Password
            <input
              className="input"
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error ? (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="btn btn-block" type="submit" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </AuthPanel>
    </div>
  );
}
