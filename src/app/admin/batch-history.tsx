"use client";

import { useEffect, useState } from "react";
import { colorLabel, describeBatches } from "@/lib/batch-rules";
import type { BatchHistoryEntry } from "@/lib/types";
import { formatInvoiceDate } from "@/lib/validate";

// `version` changes whenever the page data does, so an open history shows the newest edit.
export function BatchHistory({ url, version }: { url: string; version: unknown }) {
  const [entries, setEntries] = useState<BatchHistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const payload = (await response.json()) as { history: BatchHistoryEntry[] };
        if (stale) return;
        setEntries(payload.history);
        setFailed(false);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [url, version]);

  if (failed) return <p className="mt-2 text-danger" role="alert">The history could not be loaded. Reload the page and try again.</p>;
  if (entries === null) return <p className="mt-2 text-muted">Loading history…</p>;
  if (entries.length === 0) return <p className="mt-2 text-muted">No batch changes yet.</p>;
  return (
    <ol className="mt-2 grid gap-2" aria-label="Batch edit history">
      {entries.map((entry) => (
        <li key={entry.id} className="rounded-[10px] border border-line bg-gray-50 p-4 [overflow-wrap:anywhere]">
          <p className="font-semibold text-heading">
            {entry.kind === "color"
              ? `Lid/crimp color of batch ${entry.batch_number}`
              : `Order ${entry.order_id} · ${entry.product_name || "Untitled product"}`}
          </p>
          <p>
            <span className="text-muted">Before: </span>
            {entry.kind === "color" ? colorLabel(entry.old_value) : describeBatches(entry.old_value)}
          </p>
          <p>
            <span className="text-muted">After: </span>
            {entry.kind === "color" ? colorLabel(entry.new_value) : describeBatches(entry.new_value)}
          </p>
          <p className="text-muted">
            {formatInvoiceDate(entry.changed_at)} by {entry.changed_by}
          </p>
        </li>
      ))}
    </ol>
  );
}
