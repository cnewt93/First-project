"use client";

import { FormEvent, useId, useMemo, useState } from "react";
import { BATCH_COLOR_MAX, batchNumberMatches, colorLabel, summarizeBatches, type BatchSummary } from "@/lib/batch-rules";
import type { Batch, Order } from "@/lib/types";
import { BatchHistory } from "./batch-history";
import { formatDay, formatOrderDate } from "./order-format";

const button = "btn btn-quiet btn-sm";

type SaveColor = (batch: Batch, color: string) => Promise<string | null>;

export function AdminBatches({
  batches,
  orders,
  query,
  busy,
  onQuery,
  onOpenOrder,
  onSaveColor,
}: {
  batches: Batch[];
  orders: Order[];
  query: string;
  busy: boolean;
  onQuery: (query: string) => void;
  onOpenOrder: (id: number) => void;
  onSaveColor: SaveColor;
}) {
  const summaries = useMemo(() => summarizeBatches(batches, orders), [batches, orders]);
  const colors = useMemo(() => [...new Set(batches.flatMap((batch) => batch.lid_crimp_color ?? []))].sort(), [batches]);
  const colorList = useId();
  const text = query.trim().toLowerCase();
  const visible = summaries.filter(
    ({ batch }) =>
      text === "" ||
      batchNumberMatches(batch.batch_number, text) ||
      [batch.product_name, batch.sku, batch.lid_crimp_color].some((value) => value?.toLowerCase().includes(text)),
  );
  const products = new Map<number, BatchSummary[]>();
  for (const summary of visible) {
    products.set(summary.batch.product_id, [...(products.get(summary.batch.product_id) ?? []), summary]);
  }

  return (
    <>
      <datalist id={colorList}>
        {colors.map((color) => (
          <option key={color} value={color} />
        ))}
      </datalist>
      <p className="mt-2 text-sm text-muted">Every batch number recorded on an order, by product, with the orders that received it.</p>
      <label className="field mt-5 max-w-md">
        Search batch number, product or lid/crimp color
        <input className="input input-sm" type="search" value={query} onChange={(event) => onQuery(event.target.value)} maxLength={200} />
      </label>
      {visible.length === 0 ? (
        <p className="empty-panel mt-5 !px-5 !py-10 text-muted">
          {batches.length === 0 ? "No batch numbers yet. Add them on an order, or when you mark it shipped." : `No batch matches “${query.trim()}”.`}
        </p>
      ) : (
        [...products.values()].map((group) => (
          <section key={group[0].batch.product_id} className="mt-6">
            <h3 className="text-[15px] font-semibold text-heading">
              {group[0].batch.product_name || "Untitled product"}
              {group[0].batch.sku ? <span className="font-normal text-muted"> · {group[0].batch.sku}</span> : null}
            </h3>
            <ul className="desk-list mt-3">
              {group.map((summary) => (
                <BatchCard
                  key={summary.batch.id}
                  summary={summary}
                  searching={text !== ""}
                  busy={busy}
                  colorList={colorList}
                  version={orders}
                  onOpenOrder={onOpenOrder}
                  onSaveColor={onSaveColor}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

function BatchCard({
  summary,
  searching,
  busy,
  colorList,
  version,
  onOpenOrder,
  onSaveColor,
}: {
  summary: BatchSummary;
  searching: boolean;
  busy: boolean;
  colorList: string;
  version: unknown;
  onOpenOrder: (id: number) => void;
  onSaveColor: SaveColor;
}) {
  const { batch, uses } = summary;
  const [showOrders, setShowOrders] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const listed = searching || showOrders;

  async function saveColor(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    const problem = await onSaveColor(batch, draft ?? "");
    setPending(false);
    if (problem) setError(problem);
    else setDraft(null);
  }

  return (
    <li className="desk-item text-sm" aria-label={`Batch ${batch.batch_number}`}>
      <p className="text-[15px] font-semibold text-heading">
        Batch {batch.batch_number} · {colorLabel(batch.lid_crimp_color)}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Fact label="First order" value={summary.firstOrder ? formatOrderDate(summary.firstOrder) : "None"} />
        <Fact label="Last order" value={summary.lastOrder ? formatOrderDate(summary.lastOrder) : "None"} />
        <Fact label="Total shipped" value={String(summary.shippedQuantity)} />
        <Fact label="Not shipped yet" value={String(summary.waitingQuantity)} />
      </dl>

      {listed ? (
        <ul className="mt-3 divide-y divide-line/70 border-y border-line/70" aria-label={`Orders with batch ${batch.batch_number}`}>
          {uses.length === 0 ? <li className="py-2 text-muted">No order has this batch now. The history shows where it was.</li> : null}
          {uses.map(({ order, quantity, cancelled }) => (
            <li key={order.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <button className="text-link" type="button" onClick={() => onOpenOrder(order.id)}>
                  Order {order.id}
                </button>{" "}
                · {order.company} <span className="text-muted">· {formatOrderDate(order.created_at)}</span>
              </span>
              <span className="tabular-nums">
                Quantity {quantity}{" "}
                <span className="text-muted">
                  · {cancelled ? "Cancelled" : order.shipment ? `Shipped ${formatDay(order.shipment.shipped_on)}` : "Not shipped"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {draft === null ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {searching ? null : (
            <button className={button} type="button" aria-expanded={showOrders} onClick={() => setShowOrders(!showOrders)}>
              {showOrders ? "Hide orders" : `Show orders (${uses.length})`}
            </button>
          )}
          <button className={button} type="button" disabled={busy} onClick={() => setDraft(batch.lid_crimp_color ?? "")}>
            {batch.lid_crimp_color === null ? "Add color" : "Change color"}
          </button>
          <button className={button} type="button" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
            {showHistory ? "Hide edit history" : "Edit history"}
          </button>
        </div>
      ) : (
        <form className="mt-3 grid gap-2" onSubmit={saveColor}>
          <label className="field max-w-md">
            Lid/crimp color
            <input
              className="input input-sm"
              list={colorList}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={BATCH_COLOR_MAX}
              autoComplete="off"
            />
            <span className="font-normal text-muted">Changes this batch on every order. The old color stays in the edit history.</span>
          </label>
          {error ? <p className="text-danger" role="alert">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-sm" type="submit" disabled={pending || busy}>
              {pending || busy ? "Saving…" : "Save color"}
            </button>
            <button
              className={button}
              type="button"
              disabled={pending}
              onClick={() => {
                setDraft(null);
                setError("");
              }}
            >
              Close without saving
            </button>
          </div>
        </form>
      )}
      {showHistory ? <BatchHistory url={`/api/admin/batches/${batch.id}`} version={version} /> : null}
    </li>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium tabular-nums text-heading">{value}</dd>
    </div>
  );
}
