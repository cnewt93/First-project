"use client";

import { FormEvent, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  committedByProduct,
  countAdjustment,
  kindLabel,
  NOTE_MAX,
  orderOverview,
  stockRows,
  type Movement,
  type OverviewBucket,
  type StockItem,
  type StockRow,
  type SyncPlan,
} from "@/lib/inventory-rules";
import { chicagoDate, type OrderFilter } from "@/lib/order-status";
import type { Order } from "@/lib/types";
import { formatDay, usd } from "./order-format";

const button = "btn btn-quiet btn-sm";
const primaryButton = "btn btn-sm";

const movementTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Chicago",
  timeZoneName: "short",
});

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : movementTime.format(date);
}

function signed(quantity: number): string {
  return quantity > 0 ? `+${quantity}` : String(quantity);
}

function productLabel(row: { name: string | null; sku: string | null }): string {
  return [row.name || "Untitled product", row.sku].filter(Boolean).join(" · ");
}

type Send = (url: string, method: "POST" | "PUT", body: unknown) => Promise<{ error: string | null; payload: Record<string, unknown> }>;

export function AdminInventory({
  stock,
  orders,
  shipStation,
  onOpenOrders,
}: {
  stock: StockItem[];
  orders: Order[];
  shipStation: { connected: boolean; mock: boolean };
  onOpenOrders: (filter: OrderFilter, query?: string) => void;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [notice, setNotice] = useState("");

  const today = chicagoDate(new Date());
  const overview = useMemo(() => orderOverview(orders, today), [orders, today]);
  const committed = useMemo(() => committedByProduct(orders), [orders]);
  const rows = useMemo(() => stockRows(stock, committed), [stock, committed]);
  const byId = useMemo(() => new Map(rows.map((row) => [row.product_id, row])), [rows]);

  const send: Send = async (url, method, body) => {
    setNotice("");
    try {
      const response = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        if (payload.error === "forbidden") return { error: "Your admin session ended. Reload the page and log in again.", payload };
        return { error: typeof payload.error === "string" ? payload.error : "The change could not be saved.", payload };
      }
      return { error: null, payload };
    } catch {
      return { error: "The request did not go through. Check the connection and try again.", payload: {} };
    }
  };

  function saved(text: string) {
    startRefresh(() => {
      router.refresh();
      setNotice(text);
    });
  }

  const committedRows = rows.filter((row) => row.committed > 0).sort((a, b) => b.committed - a.committed);
  const unlinkedLines = orders
    .filter((order) => order.status !== "cancelled" && !order.shipment)
    .reduce((sum, order) => sum + order.lines.filter((line) => line.product_id === null).length, 0);

  return (
    <>
      <section className="desk-panel" aria-labelledby="inventory-orders-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="inventory-orders-heading" className="card-title">
            Wholesale orders
          </h2>
          <button className={button} type="button" onClick={() => onOpenOrders("outstanding")}>
            Open the Orders tab
          </button>
        </div>
        <p className="mt-2 text-sm text-muted">The same order records and rules as the Orders tab. Cancelled orders are left out.</p>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <OverviewTile label="Outstanding" bucket={overview.outstanding} note="to be paid or shipped" onOpen={() => onOpenOrders("outstanding")} />
          <OverviewTile label="Not paid" bucket={overview.unpaid} note="still owed" onOpen={() => onOpenOrders("unpaid")} />
          <OverviewTile label="Paid, not shipped" bucket={overview.paidNotShipped} note="ready to send" onOpen={() => onOpenOrders("to-ship")} />
          <OverviewTile
            label="Shipped this week"
            bucket={overview.shippedWeek}
            note={`since Mon ${formatDay(overview.weekStart)}`}
            onOpen={() => onOpenOrders("shipped")}
          />
          <OverviewTile
            label="Shipped this month"
            bucket={overview.shippedMonth}
            note={`since ${formatDay(overview.monthStart)}`}
            onOpen={() => onOpenOrders("shipped")}
          />
        </dl>

        <h3 className="mt-8 text-[15px] font-semibold text-heading">Units committed</h3>
        <p className="mt-1 text-sm text-muted">Ordered but not shipped yet, on orders that are not cancelled.</p>
        {committedRows.length === 0 ? (
          <div className="empty-panel mt-3 !px-5 !py-6 text-muted">
            <p>Nothing committed. Every open order is shipped.</p>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="data-table text-sm">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col" className="text-right">Units committed</th>
                  <th scope="col" className="text-right">Open orders</th>
                  <th scope="col" className="text-right">Available after</th>
                </tr>
              </thead>
              <tbody>
                {committedRows.map((row) => (
                  <tr key={row.product_id}>
                    <td>{productLabel(row)}</td>
                    <td className="num text-right">{row.committed}</td>
                    <td className="num text-right">{row.open_orders}</td>
                    <td className={`num text-right ${row.available < 0 ? "font-semibold text-danger" : ""}`}>{row.available}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {unlinkedLines > 0 ? (
          <p className="mt-2 text-sm text-muted">
            {unlinkedLines} open order {unlinkedLines === 1 ? "line is" : "lines are"} not linked to a catalog product and not counted.
          </p>
        ) : null}
        {committedRows.length > 0 ? (
          <button className={`mt-3 ${button}`} type="button" onClick={() => onOpenOrders("to-ship")}>
            See orders to ship
          </button>
        ) : null}
      </section>

      {notice ? (
        <div className="sticky top-[calc(var(--header-height)+0.75rem)] z-10 mt-5" role="status">
          <div className="notice notice-success flex flex-wrap items-center justify-between gap-x-4 gap-y-2 shadow-lift">
            <p>{notice}</p>
            <button className="text-link" type="button" onClick={() => setNotice("")}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <QuickForms rows={rows} byId={byId} send={send} busy={refreshing} onSaved={saved} />

      <LedgerTable rows={rows} send={send} busy={refreshing} version={stock} onSaved={saved} onOpenOrder={(id) => onOpenOrders("all", `#${id}`)} />

      <ShipStationSync connected={shipStation.connected} mock={shipStation.mock} send={send} busy={refreshing} onSaved={saved} />
    </>
  );
}

function OverviewTile({ label, bucket, note, onOpen }: { label: string; bucket: OverviewBucket; note: string; onOpen: () => void }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[10px] border border-line bg-gray-50 px-3 py-4 sm:px-4">
      <dt className="text-[13px] font-medium text-heading">{label}</dt>
      <dd className="num mt-1 text-[17px] font-medium text-heading sm:text-xl">
        {bucket.count} {bucket.count === 1 ? "order" : "orders"}
      </dd>
      <dd className="num text-sm text-heading [overflow-wrap:anywhere]">{usd(bucket.cents)}</dd>
      <dd className="text-xs text-muted">
        {note}
        {bucket.unpriced > 0 ? `, plus ${bucket.unpriced} with price not set` : ""}
      </dd>
      <dd className="mt-2">
        <button className="text-link text-xs" type="button" onClick={onOpen}>
          View in Orders
        </button>
      </dd>
    </div>
  );
}

function ProductSelect({ rows, value, onChange, id }: { rows: StockRow[]; value: string; onChange: (value: string) => void; id: string }) {
  return (
    <select id={id} className="input input-sm" value={value} onChange={(event) => onChange(event.target.value)} required>
      <option value="">Choose a product</option>
      {rows.map((row) => (
        <option key={row.product_id} value={row.product_id}>
          {productLabel(row)}
          {row.hidden ? " (hidden)" : ""}
        </option>
      ))}
    </select>
  );
}

function QuickForms({
  rows,
  byId,
  send,
  busy,
  onSaved,
}: {
  rows: StockRow[];
  byId: Map<number, StockRow>;
  send: Send;
  busy: boolean;
  onSaved: (text: string) => void;
}) {
  const [move, setMove] = useState({ productId: "", kind: "receive" as "receive" | "damaged" | "adjust", quantity: "", batch: "", note: "" });
  const [moveError, setMoveError] = useState("");
  const [count, setCount] = useState({ productId: "", counted: "", note: "" });
  const [countError, setCountError] = useState("");
  const [pending, setPending] = useState(false);

  const countRow = count.productId ? byId.get(Number(count.productId)) : undefined;
  const countedNumber = /^\d+$/.test(count.counted.trim()) ? Number(count.counted) : null;
  const preview = countRow && countedNumber !== null ? countAdjustment(countRow.on_hand, countedNumber) : null;

  async function saveMove(event: FormEvent) {
    event.preventDefault();
    setMoveError("");
    setPending(true);
    const { error } = await send("/api/admin/inventory/movements", "POST", {
      productId: Number(move.productId),
      kind: move.kind,
      quantity: move.quantity,
      batchNumber: move.kind === "adjust" ? null : move.batch,
      note: move.note,
    });
    setPending(false);
    if (error) return setMoveError(error);
    const row = byId.get(Number(move.productId));
    const verb = move.kind === "receive" ? "received" : move.kind === "damaged" ? "written off" : "adjusted";
    onSaved(`${productLabel(row ?? { name: null, sku: null })}: ${move.quantity} ${verb}.`);
    setMove({ ...move, quantity: "", batch: "", note: "" });
  }

  async function saveCount(event: FormEvent) {
    event.preventDefault();
    setCountError("");
    setPending(true);
    const { error, payload } = await send("/api/admin/inventory/count", "POST", {
      productId: Number(count.productId),
      counted: count.counted,
      note: count.note,
    });
    setPending(false);
    if (error) return setCountError(error);
    const adjustment = Number(payload.adjustment ?? 0);
    const label = productLabel(countRow ?? { name: null, sku: null });
    onSaved(adjustment === 0 ? `${label}: the count matches the ledger. Nothing written.` : `${label}: count saved, adjusted ${signed(adjustment)}.`);
    setCount({ ...count, counted: "", note: "" });
  }

  const disabled = busy || pending;
  return (
    <section className="desk-panel" aria-labelledby="inventory-forms-heading">
      <h2 id="inventory-forms-heading" className="card-title">
        Record stock
      </h2>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <form className="min-w-0 rounded-[10px] border border-line bg-gray-50 p-4 sm:p-5" onSubmit={saveMove} aria-label="Record a movement">
          <h3 className="text-[15px] font-semibold text-heading">Received, damaged or adjusted</h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="field sm:col-span-2" htmlFor="move-product">
              Product
              <ProductSelect id="move-product" rows={rows} value={move.productId} onChange={(productId) => setMove({ ...move, productId })} />
            </label>
            <label className="field">
              Type
              <select
                className="input input-sm"
                value={move.kind}
                onChange={(event) => setMove({ ...move, kind: event.target.value as typeof move.kind })}
              >
                <option value="receive">Received</option>
                <option value="damaged">Damaged / sample</option>
                <option value="adjust">Manual adjustment (+ or −)</option>
              </select>
            </label>
            <label className="field">
              {move.kind === "adjust" ? "Change, such as -3 or 5" : "Quantity"}
              <input
                className="input input-sm"
                inputMode={move.kind === "adjust" ? "text" : "numeric"}
                value={move.quantity}
                onChange={(event) => setMove({ ...move, quantity: event.target.value })}
                required
              />
            </label>
            {move.kind === "adjust" ? null : (
              <label className="field">
                Batch number (optional)
                <input className="input input-sm" value={move.batch} maxLength={40} onChange={(event) => setMove({ ...move, batch: event.target.value })} />
              </label>
            )}
            <label className={`field ${move.kind === "adjust" ? "sm:col-span-2" : ""}`}>
              Note (optional)
              <input className="input input-sm" value={move.note} maxLength={NOTE_MAX} onChange={(event) => setMove({ ...move, note: event.target.value })} />
            </label>
          </div>
          <button className={`mt-4 ${primaryButton}`} type="submit" disabled={disabled}>
            {move.kind === "receive" ? "Record received" : move.kind === "damaged" ? "Record damaged / sample" : "Record adjustment"}
          </button>
          {moveError ? (
            <p className="mt-2 text-sm text-danger" role="alert">
              {moveError}
            </p>
          ) : null}
        </form>

        <form className="min-w-0 rounded-[10px] border border-line bg-gray-50 p-4 sm:p-5" onSubmit={saveCount} aria-label="Set counted quantity">
          <h3 className="text-[15px] font-semibold text-heading">Set counted quantity</h3>
          <p className="mt-1 text-sm text-muted">After a shelf count. Writes one adjustment for the difference.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="field sm:col-span-2" htmlFor="count-product">
              Product
              <ProductSelect id="count-product" rows={rows} value={count.productId} onChange={(productId) => setCount({ ...count, productId })} />
            </label>
            <label className="field">
              Counted on the shelf
              <input
                className="input input-sm"
                inputMode="numeric"
                value={count.counted}
                onChange={(event) => setCount({ ...count, counted: event.target.value })}
                required
              />
            </label>
            <label className="field">
              Note (optional)
              <input className="input input-sm" value={count.note} maxLength={NOTE_MAX} onChange={(event) => setCount({ ...count, note: event.target.value })} />
            </label>
          </div>
          <p className="mt-3 text-sm text-muted" aria-live="polite">
            {countRow ? `The ledger has ${countRow.on_hand} on hand.` : "Choose a product to see its ledger count."}
            {preview === null ? "" : preview === 0 ? " The count matches; nothing will be written." : ` This writes an adjustment of ${signed(preview)}.`}
          </p>
          <button className={`mt-3 ${primaryButton}`} type="submit" disabled={disabled}>
            Save count
          </button>
          {countError ? (
            <p className="mt-2 text-sm text-danger" role="alert">
              {countError}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}

function LedgerTable({
  rows,
  send,
  busy,
  version,
  onSaved,
  onOpenOrder,
}: {
  rows: StockRow[];
  send: Send;
  busy: boolean;
  version: unknown;
  onSaved: (text: string) => void;
  onOpenOrder: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const text = query.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!lowOnly || row.low) &&
      (text === "" || (row.name ?? "").toLowerCase().includes(text) || (row.sku ?? "").toLowerCase().includes(text)),
  );
  const lowCount = rows.filter((row) => row.low).length;
  const hasHidden = rows.some((row) => row.hidden);

  return (
    <section className="desk-panel" aria-labelledby="inventory-ledger-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="inventory-ledger-heading" className="card-title">
          Inventory ledger
        </h2>
        <a className={button} href="/api/admin/inventory/export">
          Export CSV
        </a>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        On hand is the sum of every movement. Committed is ordered but not shipped. Marking an order shipped writes its
        movements; undoing the shipment or cancelling the order reverses them.
        {hasHidden ? " Hidden products are listed too." : ""}
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="field max-w-xs flex-1">
          Search product or SKU
          <input className="input input-sm" type="search" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={100} />
        </label>
        <button className="btn btn-quiet btn-sm !px-4" type="button" aria-pressed={lowOnly} onClick={() => setLowOnly(!lowOnly)}>
          Low stock ({lowCount})
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="empty-panel mt-5 !px-5 !py-10 text-muted">
          <p>No products yet. Add products in the Products tab first.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty-panel mt-5 !px-5 !py-10 text-muted">
          <p>{lowOnly ? "Nothing is at or below its low-stock threshold." : `No product matches “${query.trim()}”.`}</p>
        </div>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="data-table text-sm [&_th]:whitespace-nowrap">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col" className="text-right">On hand</th>
                <th scope="col" className="text-right">Committed</th>
                <th scope="col" className="text-right">Available</th>
                <th scope="col">Low-stock at</th>
                <th scope="col">Last movement</th>
                <th scope="col">
                  <span className="sr-only">History</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <LedgerRow
                  key={row.product_id}
                  row={row}
                  open={open === row.product_id}
                  busy={busy}
                  version={version}
                  send={send}
                  onSaved={onSaved}
                  onToggle={() => setOpen(open === row.product_id ? null : row.product_id)}
                  onOpenOrder={onOpenOrder}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function LedgerRow({
  row,
  open,
  busy,
  version,
  send,
  onSaved,
  onToggle,
  onOpenOrder,
}: {
  row: StockRow;
  open: boolean;
  busy: boolean;
  version: unknown;
  send: Send;
  onSaved: (text: string) => void;
  onToggle: () => void;
  onOpenOrder: (id: number) => void;
}) {
  const saved = row.low_stock_threshold === null ? "" : String(row.low_stock_threshold);
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const changed = draft.trim() !== saved;
  const last = row.last_movement;

  async function saveThreshold(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    const result = await send(`/api/admin/inventory/${row.product_id}/threshold`, "PUT", { threshold: draft.trim() });
    setPending(false);
    if (result.error) return setError(result.error);
    onSaved(draft.trim() === "" ? `${productLabel(row)}: low-stock threshold cleared.` : `${productLabel(row)}: low stock at ${draft.trim()}.`);
  }

  return (
    <>
      <tr>
        <td className="min-w-48">
          <span className="block font-medium text-heading [overflow-wrap:anywhere]">{row.name || "Untitled product"}</span>
          <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {row.sku ?? "No SKU"}
            {row.hidden ? <span className="chip">Hidden</span> : null}
            {row.low ? <span className="chip chip-denied">Low</span> : null}
          </span>
        </td>
        <td className="num text-right">{row.on_hand}</td>
        <td className="num text-right">{row.committed}</td>
        <td className={`num text-right ${row.available < 0 || row.low ? "font-semibold text-danger" : ""}`}>{row.available}</td>
        <td>
          <form className="flex items-center gap-2" onSubmit={saveThreshold}>
            <input
              className="input input-sm !w-20"
              inputMode="numeric"
              aria-label={`Low-stock threshold for ${productLabel(row)}`}
              placeholder="None"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            {changed ? (
              <button className={button} type="submit" disabled={busy || pending}>
                Save
              </button>
            ) : null}
          </form>
          {error ? (
            <p className="mt-1 text-xs text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </td>
        <td className="min-w-44 text-xs">
          {last ? (
            <>
              <span className="block text-heading">
                {kindLabel(last.kind)} <span className="num">{signed(last.quantity)}</span>
              </span>
              <span className="block text-muted">{formatTime(last.created_at)}</span>
            </>
          ) : (
            <span className="text-muted">None yet</span>
          )}
        </td>
        <td>
          <button className={button} type="button" aria-expanded={open} onClick={onToggle}>
            {open ? "Hide" : "History"}
          </button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={7} className="!bg-gray-50">
            <History productId={row.product_id} version={version} onOpenOrder={onOpenOrder} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

// `version` changes whenever the page data does, so an open history shows the newest movement.
function History({ productId, version, onOpenOrder }: { productId: number; version: unknown; onOpenOrder: (id: number) => void }) {
  const [history, setHistory] = useState<Movement[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    fetch(`/api/admin/inventory/${productId}/history`)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const payload = (await response.json()) as { history: Movement[] };
        if (stale) return;
        setHistory(payload.history);
        setFailed(false);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [productId, version]);

  if (failed) return <p className="text-sm text-danger" role="alert">The history could not be loaded. Reload the page and try again.</p>;
  if (!history) return <p className="text-sm text-muted">Loading history…</p>;
  if (history.length === 0) return <p className="text-sm text-muted">No movements yet.</p>;
  return (
    <div>
      <ul className="divide-y divide-line/70 text-sm">
        {history.map((movement) => (
          <li key={movement.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-2">
            <span className="min-w-0">
              <span className="font-medium text-heading">{kindLabel(movement.kind)}</span>
              {movement.batch_number ? <span className="text-muted"> · Batch {movement.batch_number}</span> : null}
              {movement.order_id ? (
                <>
                  {" · "}
                  <button className="text-link" type="button" onClick={() => onOpenOrder(movement.order_id!)}>
                    Order {movement.order_id}
                  </button>
                </>
              ) : null}
              {movement.note ? <span className="block text-muted [overflow-wrap:anywhere]">{movement.note}</span> : null}
              <span className="block text-xs text-muted">
                {formatTime(movement.created_at)} · {movement.created_by}
              </span>
            </span>
            <span className={`num shrink-0 font-medium ${movement.quantity < 0 ? "text-danger" : "text-heading"}`}>{signed(movement.quantity)}</span>
          </li>
        ))}
      </ul>
      <a className="text-link mt-2 inline-block text-sm" href={`/api/admin/inventory/export?product=${productId}`}>
        Export this product’s history as CSV
      </a>
    </div>
  );
}

function ShipStationSync({
  connected,
  mock,
  send,
  busy,
  onSaved,
}: {
  connected: boolean;
  mock: boolean;
  send: Send;
  busy: boolean;
  onSaved: (text: string) => void;
}) {
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"preview" | "apply" | null>(null);

  async function preview() {
    setError("");
    setPending("preview");
    const result = await send("/api/admin/inventory/shipstation", "POST", {});
    setPending(null);
    if (result.error) {
      setPlan(null);
      return setError(result.error);
    }
    setPlan(result.payload.plan as SyncPlan);
  }

  async function apply() {
    if (!plan) return;
    const changes = plan.rows.filter((row) => row.difference !== 0);
    setError("");
    setPending("apply");
    const result = await send("/api/admin/inventory/shipstation/apply", "POST", {
      counts: changes.map((row) => ({ productId: row.product_id, onHand: row.shipstation.on_hand })),
    });
    setPending(null);
    if (result.error) return setError(result.error);
    const written = Number(result.payload.written ?? 0);
    setPlan(null);
    onSaved(written === 0 ? "The ledger already matched ShipStation. Nothing written." : `ShipStation sync applied to ${written} ${written === 1 ? "product" : "products"}.`);
  }

  const changes = plan ? plan.rows.filter((row) => row.difference !== 0).length : 0;

  return (
    <section className="desk-panel" aria-labelledby="inventory-shipstation-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="inventory-shipstation-heading" className="card-title">
          ShipStation
        </h2>
        {connected ? (
          <button className={primaryButton} type="button" disabled={busy || pending !== null} onClick={preview}>
            {pending === "preview" ? "Reading ShipStation…" : "Sync from ShipStation"}
          </button>
        ) : null}
      </div>
      {connected ? (
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Reads on-hand counts from ShipStation and compares them with this ledger by SKU. Nothing changes until you
          apply, and nothing is ever sent to ShipStation. ShipStation only returns counts for products that use its own
          inventory feature.
          {mock ? " Local test data: this dev server uses a ShipStation mock, not the real API." : ""}
        </p>
      ) : (
        <div className="notice mt-4">
          <p className="font-semibold text-heading">ShipStation not connected</p>
          <p className="mt-1">
            To read counts from ShipStation, open ShipStation <strong>Settings &gt; Account &gt; API Settings</strong>, generate
            a <strong>V2 API key</strong> (not a V1 key and secret), and add it to the app as the <code>SHIPSTATION_API_KEY</code>{" "}
            secret. The sync only reads; it never changes anything in ShipStation.
          </p>
        </div>
      )}
      {error ? (
        <p className="notice notice-error mt-4" role="alert">
          {error}
        </p>
      ) : null}
      {plan ? (
        <div className="mt-5">
          <h3 className="text-[15px] font-semibold text-heading">Preview</h3>
          <p className="mt-1 text-sm text-muted">
            {plan.rows.length} matched {plan.rows.length === 1 ? "SKU" : "SKUs"}, {changes} with a difference.
            {plan.missing.length > 0 ? ` ${plan.missing.length} products with a SKU are not in ShipStation and stay as they are.` : ""}
          </p>
          {plan.rows.length > 0 ? (
            <div className="mt-3 overflow-x-auto">
              <table className="data-table text-sm [&_th]:whitespace-nowrap">
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col">Warehouses</th>
                    <th scope="col" className="text-right">ShipStation on hand</th>
                    <th scope="col" className="text-right">Allocated</th>
                    <th scope="col" className="text-right">Ledger on hand</th>
                    <th scope="col" className="text-right">Difference</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.rows.map((row) => (
                    <tr key={row.product_id}>
                      <td>{productLabel(row)}</td>
                      <td className="text-xs text-muted">{row.shipstation.warehouses.join(", ") || "—"}</td>
                      <td className="num text-right">{row.shipstation.on_hand}</td>
                      <td className="num text-right">{row.shipstation.allocated}</td>
                      <td className="num text-right">{row.ledger}</td>
                      <td className={`num text-right font-medium ${row.difference === 0 ? "text-muted" : "text-heading"}`}>
                        {row.difference === 0 ? "0" : signed(row.difference)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {plan.unmatched.length > 0 ? (
            <div className="notice notice-warn mt-4">
              <p className="font-semibold">
                {plan.unmatched.length} ShipStation {plan.unmatched.length === 1 ? "SKU is" : "SKUs are"} not matched and will be skipped
              </p>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {plan.unmatched.map((item) => (
                  <li key={item.sku}>
                    {item.sku} ({item.on_hand} on hand):{" "}
                    {item.reason === "ambiguous" ? "more than one product uses this SKU" : "no product has this SKU"}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className={primaryButton} type="button" disabled={busy || pending !== null || changes === 0} onClick={apply}>
              {pending === "apply" ? "Applying…" : changes === 0 ? "Already matches" : `Apply ${changes} ${changes === 1 ? "adjustment" : "adjustments"}`}
            </button>
            <button className={button} type="button" disabled={pending !== null} onClick={() => setPlan(null)}>
              Discard preview
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
