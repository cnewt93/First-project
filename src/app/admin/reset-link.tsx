"use client";

import { useState } from "react";

export function ResetLink({ viewerSub }: { viewerSub: string }) {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);

  async function create() {
    setError("");
    setLink(null);
    setCopied(false);
    setPending(true);
    try {
      const response = await fetch("/api/admin/access/reset-link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ viewerSub }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; path?: string; expiresAt?: string };
      if (!response.ok || !payload.path || !payload.expiresAt) {
        setError(payload.error || "The reset link could not be created.");
        return;
      }
      setLink({ url: `${window.location.origin}${payload.path}`, expiresAt: payload.expiresAt });
    } catch {
      setError("The reset link could not be created.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-3 text-sm">
      <button className="btn btn-quiet btn-sm" type="button" onClick={create} disabled={pending}>
        Create password reset link
      </button>
      {error ? <p className="notice notice-error mt-3" role="alert">{error}</p> : null}
      {link ? (
        <div className="notice mt-3">
          <p>
            Send this link to the customer yourself, after confirming who is asking. It works once, until{" "}
            {new Date(link.expiresAt).toLocaleString()}. A newer link replaces it.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              className="input input-sm num min-w-48 !w-auto flex-1"
              aria-label="Password reset link"
              value={link.url}
              onFocus={(event) => event.target.select()}
              readOnly
            />
            <button
              className="btn btn-quiet btn-sm"
              type="button"
              onClick={() => navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => setCopied(false))}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
